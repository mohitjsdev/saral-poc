package dkgnode

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestBuildCorsHandlerAllowlist(t *testing.T) {
	base := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	handler := buildCorsHandler("https://wallet.saral.example, https://wallet-staging.saral.example/", false).Handler(base)

	reqAllowed := httptest.NewRequest(http.MethodOptions, "/jrpc", nil)
	reqAllowed.Header.Set("Origin", "https://wallet.saral.example")
	reqAllowed.Header.Set("Access-Control-Request-Method", "POST")
	recAllowed := httptest.NewRecorder()
	handler.ServeHTTP(recAllowed, reqAllowed)
	if got := recAllowed.Header().Get("Access-Control-Allow-Origin"); got != "https://wallet.saral.example" {
		t.Fatalf("expected allowed origin header, got %q", got)
	}

	reqDenied := httptest.NewRequest(http.MethodOptions, "/jrpc", nil)
	reqDenied.Header.Set("Origin", "https://evil.example")
	reqDenied.Header.Set("Access-Control-Request-Method", "POST")
	recDenied := httptest.NewRecorder()
	handler.ServeHTTP(recDenied, reqDenied)
	if got := recDenied.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("expected empty ACAO for denied origin, got %q", got)
	}
}

func TestBuildCorsHandlerProductionFailClosed(t *testing.T) {
	base := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	handler := buildCorsHandler("", false).Handler(base)

	req := httptest.NewRequest(http.MethodOptions, "/jrpc", nil)
	req.Header.Set("Origin", "https://any.example")
	req.Header.Set("Access-Control-Request-Method", "POST")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("expected fail-closed empty ACAO in production with no allowlist, got %q", got)
	}
}

func TestParseAllowedOriginsDropsWildcards(t *testing.T) {
	got := parseAllowedOrigins("*, https://wallet.saral.example/ , ")
	if len(got) != 1 || got[0] != "https://wallet.saral.example" {
		t.Fatalf("unexpected parsed origins: %#v", got)
	}
}

