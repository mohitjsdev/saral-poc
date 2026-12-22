package auth

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/torusresearch/bijson"
	"github.com/torusresearch/torus-node/config"
)

func signTestJWT(t *testing.T, priv *rsa.PrivateKey, alg, kid string, claims map[string]interface{}) string {
	t.Helper()
	hdrJSON, err := json.Marshal(map[string]string{"alg": alg, "typ": "JWT", "kid": kid})
	assert.NoError(t, err)
	payloadJSON, err := json.Marshal(claims)
	assert.NoError(t, err)
	unsigned := base64.RawURLEncoding.EncodeToString(hdrJSON) + "." + base64.RawURLEncoding.EncodeToString(payloadJSON)
	digest := sha256.Sum256([]byte(unsigned))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, digest[:])
	assert.NoError(t, err)
	return unsigned + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func TestAuth0EmailVerifier(t *testing.T) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	assert.NoError(t, err)
	otherPriv, err := rsa.GenerateKey(rand.Reader, 2048)
	assert.NoError(t, err)

	jwksBody, err := json.Marshal(map[string]interface{}{
		"keys": []map[string]string{
			{
				"kty": "RSA",
				"use": "sig",
				"kid": "test-kid-1",
				"n":   base64.RawURLEncoding.EncodeToString(priv.N.Bytes()),
				"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(priv.E)).Bytes()),
			},
		},
	})
	assert.NoError(t, err)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/.well-known/jwks.json", r.URL.Path)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(jwksBody)
	}))
	defer srv.Close()

	prevCfg := config.GlobalMutableConfig
	defer func() { config.GlobalMutableConfig = prevCfg }()
	config.GlobalMutableConfig = config.InitMutableConfig(&config.Config{
		Auth0Domain:   srv.URL,
		Auth0ClientID: "test-auth0-client",
	})

	v := NewAuth0EmailVerifier()
	assert.Equal(t, "saral-auth0-email-passwordless", v.GetIdentifier())

	now := time.Now().Unix()
	makeReq := func(tok, vid string) *bijson.RawMessage {
		raw := bijson.RawMessage([]byte(fmt.Sprintf(`{"verifieridentifier":%q,"idtoken":%q,"verifier_id":%q}`, v.GetIdentifier(), tok, vid)))
		return &raw
	}

	// Valid token (string aud)
	validTok := signTestJWT(t, priv, "RS256", "test-kid-1", map[string]interface{}{
		"iss":            srv.URL + "/",
		"aud":            "test-auth0-client",
		"email":          "Alice@Example.com",
		"email_verified": true,
		"iat":            now,
		"exp":            now + 600,
	})
	ok, vid, err := v.VerifyRequestIdentity(makeReq(validTok, "alice@example.com"))
	assert.NoError(t, err)
	assert.True(t, ok)
	assert.Equal(t, "alice@example.com", vid)

	// Valid token (array aud)
	validArrTok := signTestJWT(t, priv, "RS256", "test-kid-1", map[string]interface{}{
		"iss":            srv.URL,
		"aud":            []string{"other", "test-auth0-client"},
		"email":          "bob@example.com",
		"email_verified": true,
		"iat":            now,
		"exp":            now + 600,
	})
	ok, vid, err = v.VerifyRequestIdentity(makeReq(validArrTok, "bob@example.com"))
	assert.NoError(t, err)
	assert.True(t, ok)
	assert.Equal(t, "bob@example.com", vid)

	// Negative test cases
	cases := []struct {
		name  string
		token string
		vid   string
	}{
		{"wrong_sig", signTestJWT(t, otherPriv, "RS256", "test-kid-1", map[string]interface{}{"iss": srv.URL + "/", "aud": "test-auth0-client", "email": "alice@example.com", "email_verified": true, "iat": now, "exp": now + 600}), "alice@example.com"},
		{"wrong_alg", signTestJWT(t, priv, "HS256", "test-kid-1", map[string]interface{}{"iss": srv.URL + "/", "aud": "test-auth0-client", "email": "alice@example.com", "email_verified": true, "iat": now, "exp": now + 600}), "alice@example.com"},
		{"wrong_iss", signTestJWT(t, priv, "RS256", "test-kid-1", map[string]interface{}{"iss": "https://evil.example.com/", "aud": "test-auth0-client", "email": "alice@example.com", "email_verified": true, "iat": now, "exp": now + 600}), "alice@example.com"},
		{"wrong_aud", signTestJWT(t, priv, "RS256", "test-kid-1", map[string]interface{}{"iss": srv.URL + "/", "aud": "wrong-client", "email": "alice@example.com", "email_verified": true, "iat": now, "exp": now + 600}), "alice@example.com"},
		{"expired", signTestJWT(t, priv, "RS256", "test-kid-1", map[string]interface{}{"iss": srv.URL + "/", "aud": "test-auth0-client", "email": "alice@example.com", "email_verified": true, "iat": now - 60, "exp": now - 10}), "alice@example.com"},
		{"stale_iat", signTestJWT(t, priv, "RS256", "test-kid-1", map[string]interface{}{"iss": srv.URL + "/", "aud": "test-auth0-client", "email": "alice@example.com", "email_verified": true, "iat": now - 300, "exp": now + 600}), "alice@example.com"},
		{"unverified_email", signTestJWT(t, priv, "RS256", "test-kid-1", map[string]interface{}{"iss": srv.URL + "/", "aud": "test-auth0-client", "email": "alice@example.com", "email_verified": false, "iat": now, "exp": now + 600}), "alice@example.com"},
		{"email_mismatch", validTok, "mallory@example.com"},
	}

	for _, tc := range cases {
		ok, vid, err := v.VerifyRequestIdentity(makeReq(tc.token, tc.vid))
		assert.Error(t, err, tc.name)
		assert.False(t, ok, tc.name)
		assert.Equal(t, "", vid, tc.name)
	}

	// Fails closed when auth0Domain/auth0ClientID are empty
	config.GlobalMutableConfig = config.InitMutableConfig(&config.Config{})
	ok, vid, err = v.VerifyRequestIdentity(makeReq(validTok, "alice@example.com"))
	assert.Error(t, err)
	assert.False(t, ok)
	assert.Equal(t, "", vid)
}

