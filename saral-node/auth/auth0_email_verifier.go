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
)

const (
	defaultAuth0Domain   = "https://dev-6z2hieuv8nm1hzy6.us.auth0.com"
	defaultAuth0ClientID = "eouZUCg0kaVQeu1UVISXoDDrQVvAFOAd"
)

// Auth0EmailVerifier verifies Auth0 Passwordless Email RS256 ID tokens via JWKS.
type Auth0EmailVerifier struct {
	Identifier string
	Domain     string
	ClientID   string
	HTTPClient *http.Client

	mu       sync.RWMutex
	keys     map[string]*rsa.PublicKey
	cachedAt time.Time
}

type auth0JWTHeader struct {
	Alg string `json:"alg"`
	Kid string `json:"kid"`
	Typ string `json:"typ"`
}

type auth0JWTClaims struct {
	Iss           string      `json:"iss"`
	Aud           interface{} `json:"aud"`
	Sub           string      `json:"sub"`
	Email         string      `json:"email"`
	EmailVerified bool        `json:"email_verified"`
	Name          string      `json:"name"`
	Exp           int64       `json:"exp"`
	Iat           int64       `json:"iat"`
}

type auth0JWKS struct {
	Keys []auth0JWK `json:"keys"`
}

type auth0JWK struct {
	Kty string `json:"kty"`
	Use string `json:"use"`
	Kid string `json:"kid"`
	Alg string `json:"alg"`
	N   string `json:"n"`
	E   string `json:"e"`
}

// Auth0VerifierParams matches the payload sent by the frontend for JWT verifiers.
type Auth0VerifierParams struct {
	IDToken    string `json:"idtoken"`
	VerifierID string `json:"verifier_id"`
}

// GetIdentifier returns the verifier identifier registered on the DKG nodes.
func (a *Auth0EmailVerifier) GetIdentifier() string {
	return a.Identifier
}

// CleanToken trims whitespace from the token.
func (a *Auth0EmailVerifier) CleanToken(token string) string {
	return strings.TrimSpace(token)
}

func (a *Auth0EmailVerifier) fetchJWKS() error {
	jwksURL := strings.TrimRight(a.Domain, "/") + "/.well-known/jwks.json"
	resp, err := a.HTTPClient.Get(jwksURL)
	if err != nil {
		return fmt.Errorf("failed to fetch Auth0 JWKS: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("Auth0 JWKS endpoint returned status %d", resp.StatusCode)
	}

	body, err := ioutil.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("failed to read Auth0 JWKS body: %v", err)
	}

	var jwks auth0JWKS
	if err := json.Unmarshal(body, &jwks); err != nil {
		return fmt.Errorf("failed to decode Auth0 JWKS: %v", err)
	}

	parsed := make(map[string]*rsa.PublicKey)
	for _, k := range jwks.Keys {
		if k.Kty != "RSA" || k.Kid == "" || k.N == "" || k.E == "" {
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
		e := 0
		for _, b := range eBytes {
			e = e<<8 + int(b)
		}
		if e <= 0 {
			continue
		}
		parsed[k.Kid] = &rsa.PublicKey{
			N: new(big.Int).SetBytes(nBytes),
			E: e,
		}
	}
	if len(parsed) == 0 {
		return errors.New("no valid RSA keys found in Auth0 JWKS")
	}

	a.mu.Lock()
	a.keys = parsed
	a.cachedAt = time.Now()
	a.mu.Unlock()
	return nil
}

func (a *Auth0EmailVerifier) getPublicKey(kid string) (*rsa.PublicKey, error) {
	a.mu.RLock()
	key, ok := a.keys[kid]
	expired := time.Since(a.cachedAt) > time.Hour
	a.mu.RUnlock()

	if ok && !expired {
		return key, nil
	}

	if err := a.fetchJWKS(); err != nil {
		return nil, err
	}

	a.mu.RLock()
	key, ok = a.keys[kid]
	a.mu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("Auth0 JWKS key id %q not found", kid)
	}
	return key, nil
}

func audMatches(aud interface{}, expected string) bool {
	if expected == "" {
		return true
	}
	switch v := aud.(type) {
	case string:
		return v == expected
	case []interface{}:
		for _, item := range v {
			if s, ok := item.(string); ok && s == expected {
				return true
			}
		}
	}
	return false
}

// VerifyRequestIdentity cryptographically verifies an Auth0 RS256 ID token.
func (a *Auth0EmailVerifier) VerifyRequestIdentity(rawPayload *bijson.RawMessage) (bool, string, error) {
	var p Auth0VerifierParams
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
		return false, "", fmt.Errorf("invalid JWT header encoding: %v", err)
	}
	var header auth0JWTHeader
	if err := json.Unmarshal(headerBytes, &header); err != nil {
		return false, "", fmt.Errorf("invalid JWT header JSON: %v", err)
	}
	if header.Alg != "RS256" || header.Kid == "" {
		return false, "", fmt.Errorf("unsupported JWT alg %q or missing kid", header.Alg)
	}

	pubKey, err := a.getPublicKey(header.Kid)
	if err != nil {
		return false, "", err
	}

	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return false, "", fmt.Errorf("invalid JWT signature encoding: %v", err)
	}

	signingInput := parts[0] + "." + parts[1]
	digest := sha256.Sum256([]byte(signingInput))
	if err := rsa.VerifyPKCS1v15(pubKey, crypto.SHA256, digest[:], sigBytes); err != nil {
		return false, "", fmt.Errorf("invalid Auth0 ID token signature: %v", err)
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return false, "", fmt.Errorf("invalid JWT payload encoding: %v", err)
	}
	var claims auth0JWTClaims
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return false, "", fmt.Errorf("invalid JWT payload JSON: %v", err)
	}

	expectedIss := strings.TrimRight(a.Domain, "/") + "/"
	actualIss := strings.TrimRight(claims.Iss, "/") + "/"
	if !strings.EqualFold(actualIss, expectedIss) {
		return false, "", fmt.Errorf("unexpected Auth0 issuer %q (expected %q)", claims.Iss, expectedIss)
	}

	if !audMatches(claims.Aud, a.ClientID) {
		return false, "", errors.New("Auth0 token audience does not match client ID")
	}

	if claims.Exp <= 0 || time.Unix(claims.Exp, 0).Add(60*time.Second).Before(time.Now()) {
		return false, "", errors.New("Auth0 ID token expired")
	}

	if !claims.EmailVerified {
		return false, "", errors.New("Auth0 email is not verified")
	}

	vidLower := strings.ToLower(p.VerifierID)
	emailLower := strings.ToLower(strings.TrimSpace(claims.Email))
	nameLower := strings.ToLower(strings.TrimSpace(claims.Name))
	if vidLower != emailLower && vidLower != nameLower {
		return false, "", fmt.Errorf("verifier_id %q does not match Auth0 token email %q", p.VerifierID, claims.Email)
	}

	return true, vidLower, nil
}

// NewAuth0EmailVerifier constructs the Auth0 Email Passwordless verifier.
func NewAuth0EmailVerifier() *Auth0EmailVerifier {
	domain := strings.TrimSpace(os.Getenv("AUTH0_DOMAIN"))
	if domain == "" {
		domain = defaultAuth0Domain
	}
	clientID := strings.TrimSpace(os.Getenv("AUTH0_CLIENT_ID"))
	if clientID == "" {
		clientID = defaultAuth0ClientID
	}
	return &Auth0EmailVerifier{
		Identifier: "saral-auth0-email-passwordless",
		Domain:     domain,
		ClientID:   clientID,
		HTTPClient: &http.Client{Timeout: 10 * time.Second},
		keys:       make(map[string]*rsa.PublicKey),
	}
}

