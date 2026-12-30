package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestModelPolicy(t *testing.T) {
	if _, err := completion(context.Background(), modelInput{Provider: "compatible", Base: "http://example.org/v1", Key: "test", Model: "test"}, ""); err == nil {
		t.Fatal("must refuse non-local plaintext requests")
	}
	if _, err := completion(context.Background(), modelInput{Provider: "deepseek", Model: "test"}, ""); err == nil {
		t.Fatal("must require API key")
	}
}
func TestCompatible(t *testing.T) {
	if os.Getenv("TEST_MODEL") == "" {
		t.Skip("requires loopback")
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer unit" {
			t.Error("request format")
		}
		fmt.Fprint(w, `{"choices":[{"message":{"content":"ok"}}]}`)
	}))
	defer srv.Close()
	text, err := completion(context.Background(), modelInput{Provider: "compatible", Base: srv.URL + "/v1", Model: "example", Key: "unit"}, "test")
	if err != nil || text != "ok" {
		t.Fatal(err, text)
	}
}
func TestLocalCodex(t *testing.T) {
	if os.Getenv("TEST_MODEL") == "" {
		t.Skip("opt in")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Second)
	defer cancel()
	text, err := runCodex(ctx, currentModel(), instructions("test"))
	if err != nil || !strings.Contains(text, "成功") {
		t.Fatal(err, text)
	}
	t.Log(currentModel(), text)
}

func TestBuddyModelRoundTrip(t *testing.T) {
	if os.Getenv("TEST_BUDDY_MODEL") != "1" {
		t.Skip("opt in for Codex")
	}
	r := httptest.NewRequest("POST", "http://localhost/control/analysis", strings.NewReader(`{"provider":"codex","kind":"buddy","context":"{\"question\":\"请只回复四个字：小橘收到\",\"entries\":[]}"}`))
	r.Header.Set("Origin", "http://localhost")
	r.Header.Set("X-Zhiyu", "unit")
	w := httptest.NewRecorder()
	d := desktop{key: "unit"}
	d.control(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "小橘收到") {
		t.Fatal(w.Code, w.Body.String())
	}
	t.Log("buddy model replied")
}
