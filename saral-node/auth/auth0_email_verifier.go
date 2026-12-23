package auth

import (
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io/ioutil"
	"math/big"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/torusresearch/bijson"
	"github.com/torusresearch/torus-node/config"
)

const auth0EmailVerifierIdentifier = "saral-auth0-email-passwordless"

// Auth0EmailVerifier verifies RS256 ID tokens issued by Auth0 Passwordless Email OTP.
// It resolves domain/clientID from struct overrides, GlobalMutableConfig (auth0Domain /
// auth0ClientID), or environment variables (AUTH0_DOMAIN / AUTH0_CLIENT_ID), and fails
// closed when unconfigured.
type Auth0EmailVerifier struct {
	Domain        string
	ClientID      string
	Timeout       time.Duration
	CacheTTL      time.Duration
	RefreshMinGap time.Duration
	HTTPClient    *http.Client

	mu          sync.Mutex
	cachedURL   string
	cachedAt    time.Time
	lastAttempt time.Time
	keysByKid   map[string]*rsa.PublicKey
}

type auth0VerifierParams struct {
	IDToken    string `json:"idtoken"`
	VerifierID string `json:"verifier_id"`
}

type auth0JWTHeader struct {
	Alg string `json:"alg"`
	Kid string `json:"kid"`
}

type auth0JWTClaims struct {
	Iss           string          `json:"iss"`
	Aud           json.RawMessage `json:"aud"`
	Email         string          `json:"email"`
	EmailVerified bool            `json:"email_verified"`
	Iat           int64           `json:"iat"`
	Exp           int64           `json:"exp"`
}

type auth0JWKSResponse struct {
	Keys []struct {
		Kty string `json:"kty"`
		Kid string `json:"kid"`
		Use string `json:"use"`
		N   string `json:"n"`
		E   string `json:"e"`
	} `json:"keys"`
}

// NewAuth0EmailVerifier constructs a verifier for Auth0 Passwordless Email OTP JWTs.
// Timeout defaults to 1 hour (matching GoogleVerifier) so users can sign transfers
// throughout their active session without being blocked after 2 minutes.
func NewAuth0EmailVerifier() *Auth0EmailVerifier {
	return &Auth0EmailVerifier{
		Timeout:       1 * time.Hour,
		CacheTTL:      1 * time.Hour,
		RefreshMinGap: 30 * time.Second,
		HTTPClient: &http.Client{
			Timeout: 10 * time.Second,
		},
		keysByKid: make(map[string]*rsa.PublicKey),
	}
}

// GetIdentifier returns the verifier identifier registered on Go DKG nodes.
func (a *Auth0EmailVerifier) GetIdentifier() string {
	return auth0EmailVerifierIdentifier
}

// CleanToken trims surrounding whitespace to prevent replay mutations.
func (a *Auth0EmailVerifier) CleanToken(token string) string {
	return strings.TrimSpace(token)
}

func normalizeAuth0Domain(raw string) string {
	return strings.TrimRight(strings.TrimSpace(raw), "/")
}

func (a *Auth0EmailVerifier) resolveConfig() (string, string) {
	domain := normalizeAuth0Domain(a.Domain)
	clientID := strings.TrimSpace(a.ClientID)

	if config.GlobalMutableConfig != nil {
		if domain == "" {
			domain = normalizeAuth0Domain(config.GlobalMutableConfig.GetS("Auth0Domain"))
		}
		if clientID == "" {
			clientID = strings.TrimSpace(config.GlobalMutableConfig.GetS("Auth0ClientID"))
		}
	}

	if domain == "" {
		domain = normalizeAuth0Domain(os.Getenv("AUTH0_DOMAIN"))
	}
	if clientID == "" {
		clientID = strings.TrimSpace(os.Getenv("AUTH0_CLIENT_ID"))
	}
	return domain, clientID
}

func (a *Auth0EmailVerifier) fetchJWKS(jwksURL string) (map[string]*rsa.PublicKey, error) {
	client := a.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	resp, err := client.Get(jwksURL)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch Auth0 JWKS: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("Auth0 JWKS endpoint returned status %d", resp.StatusCode)
	}

	body, err := ioutil.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("failed to read Auth0 JWKS body: %v", err)
	}

	var jwks auth0JWKSResponse
	if err := json.Unmarshal(body, &jwks); err != nil {
		return nil, fmt.Errorf("failed to decode Auth0 JWKS: %v", err)
	}

	parsed := make(map[string]*rsa.PublicKey)
	for _, k := range jwks.Keys {
		if k.Kty != "RSA" || k.Kid == "" || k.N == "" || k.E == "" {
			continue
		}
		if k.Use != "" && k.Use != "sig" {
			continue
		}
		nBytes, err := base64.RawURLEncoding.DecodeString(k.N)
		if err != nil {
			continue
		}
		eBytes, err := base64.RawURLEncoding.DecodeString(k.E)
		if err != nil {
			continue
		}
		eInt := new(big.Int).SetBytes(eBytes)
		if !eInt.IsInt64() || eInt.Int64() <= 0 {
			continue
		}
		parsed[k.Kid] = &rsa.PublicKey{
			N: new(big.Int).SetBytes(nBytes),
			E: int(eInt.Int64()),
		}
	}
	if len(parsed) == 0 {
		return nil, errors.New("no valid RSA keys found in Auth0 JWKS")
	}
	return parsed, nil
}

func (a *Auth0EmailVerifier) getPublicKey(jwksURL, kid string) (*rsa.PublicKey, error) {
	a.mu.Lock()
	defer a.mu.Unlock()

	if a.keysByKid == nil {
		a.keysByKid = make(map[string]*rsa.PublicKey)
	}

	now := time.Now()
	sameURL := a.cachedURL == jwksURL
	cacheFresh := sameURL && len(a.keysByKid) > 0 && now.Sub(a.cachedAt) < a.CacheTTL

	if cacheFresh {
		if key, ok := a.keysByKid[kid]; ok {
			return key, nil
		}
	}

	if sameURL && !a.lastAttempt.IsZero() && now.Sub(a.lastAttempt) < a.RefreshMinGap && len(a.keysByKid) > 0 {
		if key, ok := a.keysByKid[kid]; ok {
			return key, nil
		}
		return nil, fmt.Errorf("Auth0 JWKS key id %q not found (refresh throttled)", kid)
	}

	a.lastAttempt = now
	keys, err := a.fetchJWKS(jwksURL)
	if err != nil {
		return nil, err
	}
	a.keysByKid = keys
	a.cachedURL = jwksURL
	a.cachedAt = now

	key, ok := a.keysByKid[kid]
	if !ok {
		return nil, fmt.Errorf("Auth0 JWKS key id %q not found", kid)
	}
	return key, nil
}

func audienceContains(raw json.RawMessage, expected string) bool {
	if expected == "" || len(raw) == 0 {
		return false
	}
	var single string
	if err := json.Unmarshal(raw, &single); err == nil {
		return single == expected
	}
	var multiple []string
	if err := json.Unmarshal(raw, &multiple); err == nil {
		for _, item := range multiple {
			if item == expected {
				return true
			}
		}
	}
	return false
}

// VerifyRequestIdentity cryptographically verifies an Auth0 RS256 ID token against JWKS,
// iss, aud, exp, iat, email_verified, and exact email match.
func (a *Auth0EmailVerifier) VerifyRequestIdentity(rawPayload *bijson.RawMessage) (bool, string, error) {
	domain, clientID := a.resolveConfig()
	if domain == "" || clientID == "" {
		return false, "", errors.New("Auth0 email verifier is not configured (auth0Domain/AUTH0_DOMAIN and auth0ClientID/AUTH0_CLIENT_ID are required)")
	}

	var p auth0VerifierParams
	if err := bijson.Unmarshal(*rawPayload, &p); err != nil {
		return false, "", err
	}

	p.IDToken = a.CleanToken(p.IDToken)
	p.VerifierID = strings.TrimSpace(p.VerifierID)
	if p.VerifierID == "" || p.IDToken == "" {
		return false, "", errors.New("invalid payload parameters")
	}

	parts := strings.Split(p.IDToken, ".")
	if len(parts) != 3 {
		return false, "", errors.New("invalid Auth0 ID token format")
	}

	headerBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return false, "", errors.New("invalid JWT header encoding")
	}
	var hdr auth0JWTHeader
	if err := json.Unmarshal(headerBytes, &hdr); err != nil {
		return false, "", errors.New("invalid JWT header JSON")
	}
	if hdr.Alg != "RS256" || hdr.Kid == "" {
		return false, "", fmt.Errorf("unsupported JWT alg %q or missing kid", hdr.Alg)
	}

	jwksURL := domain + "/.well-known/jwks.json"
	pubKey, err := a.getPublicKey(jwksURL, hdr.Kid)
	if err != nil {
		return false, "", err
	}

	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return false, "", errors.New("invalid JWT signature encoding")
	}

	signedInput := parts[0] + "." + parts[1]
	digest := sha256.Sum256([]byte(signedInput))
	if err := rsa.VerifyPKCS1v15(pubKey, crypto.SHA256, digest[:], sigBytes); err != nil {
		return false, "", fmt.Errorf("invalid Auth0 ID token signature: %v", err)
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return false, "", errors.New("invalid JWT payload encoding")
	}
	var claims auth0JWTClaims
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return false, "", errors.New("invalid JWT payload JSON")
	}

	if !strings.EqualFold(normalizeAuth0Domain(claims.Iss), domain) {
		return false, "", fmt.Errorf("unexpected Auth0 issuer %q (expected %q)", claims.Iss, domain)
	}
	if !audienceContains(claims.Aud, clientID) {
		return false, "", errors.New("Auth0 token audience does not match client ID")
	}

	now := time.Now()
	if claims.Exp <= now.Unix() {
		return false, "", errors.New("Auth0 ID token expired")
	}
	if claims.Iat <= 0 {
		return false, "", errors.New("Auth0 ID token missing iat")
	}
	issuedAt := time.Unix(claims.Iat, 0)
	if issuedAt.After(now.Add(60 * time.Second)) {
		return false, "", errors.New("Auth0 ID token issued in the future")
	}
	if a.Timeout > 0 && issuedAt.Add(a.Timeout).Before(now) {
		return false, "", errors.New("Auth0 ID token issued time exceeded freshness window")
	}

	if !claims.EmailVerified {
		return false, "", errors.New("Auth0 email is not verified")
	}

	email := strings.ToLower(strings.TrimSpace(claims.Email))
	if email == "" || !strings.EqualFold(p.VerifierID, email) {
		return false, "", fmt.Errorf("verifier_id %q does not match Auth0 token email %q", p.VerifierID, claims.Email)
	}

	return true, email, nil
}
