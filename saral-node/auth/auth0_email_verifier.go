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
	"strings"
	"sync"
	"time"

	"github.com/torusresearch/bijson"
	"github.com/torusresearch/torus-node/config"
)

const auth0EmailVerifierIdentifier = "saral-auth0-email-passwordless"

// Auth0EmailVerifier verifies RS256 ID tokens issued by Auth0 Passwordless Email OTP.
type Auth0EmailVerifier struct {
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

type jwtHeader struct {
	Alg string `json:"alg"`
	Kid string `json:"kid"`
}

type auth0Claims struct {
	Iss           string          `json:"iss"`
	Aud           json.RawMessage `json:"aud"`
	Email         string          `json:"email"`
	EmailVerified bool            `json:"email_verified"`
	Iat           int64           `json:"iat"`
	Exp           int64           `json:"exp"`
}

type jwksResponse struct {
	Keys []struct {
		Kty string `json:"kty"`
		Kid string `json:"kid"`
		Use string `json:"use"`
		N   string `json:"n"`
		E   string `json:"e"`
	} `json:"keys"`
}

// NewAuth0EmailVerifier constructs a verifier for Auth0 Passwordless Email OTP JWTs.
func NewAuth0EmailVerifier() *Auth0EmailVerifier {
	return &Auth0EmailVerifier{
		Timeout:       120 * time.Second,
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
	return strings.Trim(token, " ")
}

func normalizeDomain(raw string) string {
	return strings.TrimRight(strings.TrimSpace(raw), "/")
}

func parseRSAPublicKey(nStr, eStr string) (*rsa.PublicKey, error) {
	nBytes, err := base64.RawURLEncoding.DecodeString(nStr)
	if err != nil {
		return nil, fmt.Errorf("decode jwk n: %v", err)
	}
	eBytes, err := base64.RawURLEncoding.DecodeString(eStr)
	if err != nil {
		return nil, fmt.Errorf("decode jwk e: %v", err)
	}
	if len(nBytes) == 0 || len(eBytes) == 0 {
		return nil, errors.New("empty jwk modulus or exponent")
	}
	eVal := new(big.Int).SetBytes(eBytes).Int64()
	if eVal <= 1 {
		return nil, errors.New("invalid jwk exponent")
	}
	return &rsa.PublicKey{
		N: new(big.Int).SetBytes(nBytes),
		E: int(eVal),
	}, nil
}

func (a *Auth0EmailVerifier) getPublicKey(jwksURL, kid string) (*rsa.PublicKey, error) {
	a.mu.Lock()
	defer a.mu.Unlock()

	cacheValid := a.cachedURL == jwksURL && len(a.keysByKid) > 0 && time.Since(a.cachedAt) < a.CacheTTL
	if cacheValid {
		if key, ok := a.keysByKid[kid]; ok {
			return key, nil
		}
		// Unknown kid: rate-limit refreshes so callers cannot spam Auth0 JWKS
		if time.Since(a.lastAttempt) < a.RefreshMinGap {
			return nil, fmt.Errorf("unknown jwt kid %q", kid)
		}
	}

	a.lastAttempt = time.Now()
	client := a.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	resp, err := client.Get(jwksURL)
	if err != nil {
		return nil, fmt.Errorf("fetch jwks: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("jwks endpoint returned HTTP %d", resp.StatusCode)
	}
	body, err := ioutil.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("read jwks: %v", err)
	}
	var jwks jwksResponse
	if err := json.Unmarshal(body, &jwks); err != nil {
		return nil, fmt.Errorf("parse jwks: %v", err)
	}

	parsed := make(map[string]*rsa.PublicKey)
	for _, k := range jwks.Keys {
		if k.Kty != "RSA" || k.Kid == "" || (k.Use != "" && k.Use != "sig") {
			continue
		}
		pub, err := parseRSAPublicKey(k.N, k.E)
		if err != nil {
			continue
		}
		parsed[k.Kid] = pub
	}
	if len(parsed) == 0 {
		return nil, errors.New("no valid RSA signing keys in jwks")
	}
	a.cachedURL = jwksURL
	a.cachedAt = time.Now()
	a.keysByKid = parsed

	key, ok := parsed[kid]
	if !ok {
		return nil, fmt.Errorf("jwt kid %q not found in jwks", kid)
	}
	return key, nil
}

func audienceContains(raw json.RawMessage, expected string) bool {
	var single string
	if err := json.Unmarshal(raw, &single); err == nil {
		return single == expected
	}
	var list []string
	if err := json.Unmarshal(raw, &list); err == nil {
		for _, aud := range list {
			if aud == expected {
				return true
			}
		}
	}
	return false
}

// VerifyRequestIdentity verifies an Auth0 RS256 ID token against JWKS, iss, aud, exp, iat, and email.
func (a *Auth0EmailVerifier) VerifyRequestIdentity(rawPayload *bijson.RawMessage) (bool, string, error) {
	var p auth0VerifierParams
	if err := bijson.Unmarshal(*rawPayload, &p); err != nil {
		return false, "", err
	}
	p.IDToken = a.CleanToken(p.IDToken)
	p.VerifierID = strings.TrimSpace(p.VerifierID)
	if p.VerifierID == "" || p.IDToken == "" {
		return false, "", errors.New("invalid payload parameters")
	}

	if config.GlobalMutableConfig == nil {
		return false, "", errors.New("node mutable config not initialized")
	}
	domain := normalizeDomain(config.GlobalMutableConfig.GetS("Auth0Domain"))
	clientID := strings.TrimSpace(config.GlobalMutableConfig.GetS("Auth0ClientID"))
	if domain == "" || clientID == "" {
		return false, "", errors.New("auth0Domain or auth0ClientID not configured on node")
	}

	parts := strings.Split(p.IDToken, ".")
	if len(parts) != 3 {
		return false, "", errors.New("malformed jwt")
	}
	headerBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return false, "", errors.New("invalid jwt header encoding")
	}
	var hdr jwtHeader
	if err := json.Unmarshal(headerBytes, &hdr); err != nil {
		return false, "", errors.New("invalid jwt header json")
	}
	if hdr.Alg != "RS256" || hdr.Kid == "" {
		return false, "", errors.New("unsupported jwt algorithm or missing kid")
	}

	jwksURL := domain + "/.well-known/jwks.json"
	pubKey, err := a.getPublicKey(jwksURL, hdr.Kid)
	if err != nil {
		return false, "", err
	}

	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return false, "", errors.New("invalid jwt signature encoding")
	}
	signedInput := parts[0] + "." + parts[1]
	digest := sha256.Sum256([]byte(signedInput))
	if err := rsa.VerifyPKCS1v15(pubKey, crypto.SHA256, digest[:], sigBytes); err != nil {
		return false, "", errors.New("invalid jwt signature")
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return false, "", errors.New("invalid jwt payload encoding")
	}
	var claims auth0Claims
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return false, "", errors.New("invalid jwt claims json")
	}

	if normalizeDomain(claims.Iss) != domain {
		return false, "", errors.New("jwt issuer does not match auth0Domain")
	}
	if !audienceContains(claims.Aud, clientID) {
		return false, "", errors.New("jwt audience does not match auth0ClientID")
	}

	now := time.Now()
	if claims.Exp <= now.Unix() {
		return false, "", errors.New("jwt is expired")
	}
	if claims.Iat <= 0 {
		return false, "", errors.New("jwt missing iat")
	}
	issuedAt := time.Unix(claims.Iat, 0)
	if issuedAt.After(now.Add(60 * time.Second)) {
		return false, "", errors.New("jwt issued in the future")
	}
	if a.Timeout > 0 && issuedAt.Add(a.Timeout).Before(now) {
		return false, "", errors.New("jwt issued time exceeded freshness window")
	}

	if !claims.EmailVerified {
		return false, "", errors.New("jwt email is not verified")
	}
	email := strings.ToLower(strings.TrimSpace(claims.Email))
	if email == "" || !strings.EqualFold(p.VerifierID, email) {
		return false, "", errors.New("email does not match verifier_id")
	}

	return true, email, nil
}
