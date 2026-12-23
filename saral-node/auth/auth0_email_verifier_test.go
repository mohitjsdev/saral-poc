package auth

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/torusresearch/bijson"
)

func mustGenerateTestRSAKey(t *testing.T) *rsa.PrivateKey {
	t.Helper()
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("failed to generate RSA key: %v", err)
	}
	return priv
}

func startMockJWKSServer(t *testing.T, kid string, pub *rsa.PublicKey) *httptest.Server {
	t.Helper()
	eBytes := big.NewInt(int64(pub.E)).Bytes()
	jwks := auth0JWKS{
		Keys: []auth0JWK{
			{
				Kty: "RSA",
				Use: "sig",
				Kid: kid,
				Alg: "RS256",
				N:   base64.RawURLEncoding.EncodeToString(pub.N.Bytes()),
				E:   base64.RawURLEncoding.EncodeToString(eBytes),
			},
		},
	}
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/.well-known/jwks.json" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(jwks)
	}))
}

func signTestJWT(t *testing.T, priv *rsa.PrivateKey, header map[string]interface{}, claims map[string]interface{}) string {
	t.Helper()
	hb, err := json.Marshal(header)
	if err != nil {
		t.Fatalf("marshal header: %v", err)
	}
	cb, err := json.Marshal(claims)
	if err != nil {
		t.Fatalf("marshal claims: %v", err)
	}
	input := base64.RawURLEncoding.EncodeToString(hb) + "." + base64.RawURLEncoding.EncodeToString(cb)
	digest := sha256.Sum256([]byte(input))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, digest[:])
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return input + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func makeRawAuth0Payload(t *testing.T, verifierID, idToken string) *bijson.RawMessage {
	t.Helper()
	b, err := bijson.Marshal(Auth0VerifierParams{
		VerifierID: verifierID,
		IDToken:    idToken,
	})
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	raw := bijson.RawMessage(b)
	return &raw
}

func newTestAuth0Verifier(domain, clientID string) *Auth0EmailVerifier {
	return &Auth0EmailVerifier{
		Identifier: "saral-auth0-email-passwordless",
		Domain:     domain,
		ClientID:   clientID,
		HTTPClient: &http.Client{Timeout: 5 * time.Second},
		keys:       make(map[string]*rsa.PublicKey),
	}
}

func TestAuth0EmailVerifier_ValidAndAudFormats(t *testing.T) {
	priv := mustGenerateTestRSAKey(t)
	srv := startMockJWKSServer(t, "kid-1", &priv.PublicKey)
	defer srv.Close()

	clientID := "test-client-id"
	verifier := newTestAuth0Verifier(srv.URL, clientID)
	header := map[string]interface{}{"alg": "RS256", "kid": "kid-1", "typ": "JWT"}

	tests := []struct {
		name string
		aud  interface{}
	}{
		{name: "string audience", aud: clientID},
		{name: "array audience", aud: []string{"other-aud", clientID}},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			token := signTestJWT(t, priv, header, map[string]interface{}{
				"iss":            srv.URL + "/",
				"aud":            tc.aud,
				"email":          "User@Example.com",
				"email_verified": true,
				"name":           "Different Name",
				"exp":            time.Now().Add(10 * time.Minute).Unix(),
			})
			ok, vid, err := verifier.VerifyRequestIdentity(makeRawAuth0Payload(t, "user@example.com", token))
			if err != nil {
				t.Fatalf("expected valid token, got error: %v", err)
			}
			if !ok || vid != "user@example.com" {
				t.Fatalf("expected (true, user@example.com), got (%v, %q)", ok, vid)
			}
		})
	}
}

func TestAuth0EmailVerifier_Rejections(t *testing.T) {
	priv := mustGenerateTestRSAKey(t)
	wrongPriv := mustGenerateTestRSAKey(t)
	srv := startMockJWKSServer(t, "kid-1", &priv.PublicKey)
	defer srv.Close()

	clientID := "test-client-id"
	validHeader := map[string]interface{}{"alg": "RS256", "kid": "kid-1", "typ": "JWT"}
	baseClaims := func() map[string]interface{} {
		return map[string]interface{}{
			"iss":            srv.URL + "/",
			"aud":            clientID,
			"email":          "alice@example.com",
			"email_verified": true,
			"name":           "victim@example.com",
			"exp":            time.Now().Add(10 * time.Minute).Unix(),
		}
	}

	cases := []struct {
		name       string
		verifier   *Auth0EmailVerifier
		verifierID string
		token      string
		wantSubstr string
	}{
		{
			name:       "unconfigured verifier fails closed",
			verifier:   newTestAuth0Verifier("", ""),
			verifierID: "alice@example.com",
			token:      "a.b.c",
			wantSubstr: "not configured",
		},
		{
			name:       "rejects name spoofing when email differs",
			verifier:   newTestAuth0Verifier(srv.URL, clientID),
			verifierID: "victim@example.com",
			token:      signTestJWT(t, priv, validHeader, baseClaims()),
			wantSubstr: "does not match Auth0 token email",
		},
		{
			name:       "rejects unverified email",
			verifier:   newTestAuth0Verifier(srv.URL, clientID),
			verifierID: "alice@example.com",
			token: func() string {
				c := baseClaims()
				c["email_verified"] = false
				return signTestJWT(t, priv, validHeader, c)
			}(),
			wantSubstr: "not verified",
		},
		{
			name:       "rejects expired token",
			verifier:   newTestAuth0Verifier(srv.URL, clientID),
			verifierID: "alice@example.com",
			token: func() string {
				c := baseClaims()
				c["exp"] = time.Now().Add(-5 * time.Minute).Unix()
				return signTestJWT(t, priv, validHeader, c)
			}(),
			wantSubstr: "expired",
		},
		{
			name:       "rejects wrong issuer",
			verifier:   newTestAuth0Verifier(srv.URL, clientID),
			verifierID: "alice@example.com",
			token: func() string {
				c := baseClaims()
				c["iss"] = "https://attacker.example.com/"
				return signTestJWT(t, priv, validHeader, c)
			}(),
			wantSubstr: "unexpected Auth0 issuer",
		},
		{
			name:       "rejects wrong audience",
			verifier:   newTestAuth0Verifier(srv.URL, clientID),
			verifierID: "alice@example.com",
			token: func() string {
				c := baseClaims()
				c["aud"] = "wrong-client-id"
				return signTestJWT(t, priv, validHeader, c)
			}(),
			wantSubstr: "audience",
		},
		{
			name:       "rejects invalid signature",
			verifier:   newTestAuth0Verifier(srv.URL, clientID),
			verifierID: "alice@example.com",
			token:      signTestJWT(t, wrongPriv, validHeader, baseClaims()),
			wantSubstr: "signature",
		},
		{
			name:       "rejects unknown kid",
			verifier:   newTestAuth0Verifier(srv.URL, clientID),
			verifierID: "alice@example.com",
			token:      signTestJWT(t, priv, map[string]interface{}{"alg": "RS256", "kid": "missing-kid"}, baseClaims()),
			wantSubstr: "not found",
		},
		{
			name:       "rejects unsupported alg",
			verifier:   newTestAuth0Verifier(srv.URL, clientID),
			verifierID: "alice@example.com",
			token:      signTestJWT(t, priv, map[string]interface{}{"alg": "HS256", "kid": "kid-1"}, baseClaims()),
			wantSubstr: "unsupported JWT alg",
		},
		{
			name:       "rejects malformed token",
			verifier:   newTestAuth0Verifier(srv.URL, clientID),
			verifierID: "alice@example.com",
			token:      "not-a-jwt",
			wantSubstr: "invalid Auth0 ID token format",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ok, vid, err := tc.verifier.VerifyRequestIdentity(makeRawAuth0Payload(t, tc.verifierID, tc.token))
			if err == nil {
				t.Fatalf("expected error containing %q, got success (%v, %q)", tc.wantSubstr, ok, vid)
			}
			if !strings.Contains(err.Error(), tc.wantSubstr) {
				t.Fatalf("expected error containing %q, got %q", tc.wantSubstr, err.Error())
			}
			if ok || vid != "" {
				t.Fatalf("expected (false, \"\"), got (%v, %q)", ok, vid)
			}
		})
	}
}

