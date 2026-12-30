package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestStudioPolicy(t *testing.T) {
	if rulesFor("buddy") != editorRules || rulesFor("studio") == editorRules {
		t.Fatal("separate model instructions")
	}
	for _, s := range []sketchRequest{{Kind: "game", Seconds: 3}, {Kind: "video", Seconds: 31, Prompt: "x"}, {Kind: "html", Seconds: 1, Prompt: "x"}} {
		if s.valid() {
			t.Fatal(s)
		}
	}
	d := desktop{key: "test"}
	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", "http://localhost/studio-frame.html", nil)
	server("localhost", "/", &d).Handler.ServeHTTP(w, r)
	policy := w.Header().Get("Content-Security-Policy")
	for _, directive := range []string{"script-src http://localhost/studio-frame.js;", "sandbox allow-scripts", "worker-src blob:", "connect-src 'none'", "frame-ancestors 'self'"} {
		if w.Code != 200 || !strings.Contains(policy, directive) || strings.Contains(policy, "allow-same-origin") {
			t.Fatal(w.Code, policy)
		}
	}
}

func TestStudioCodex(t *testing.T) {
	if os.Getenv("TEST_STUDIO") != "1" {
		t.Skip("opt in to local Codex")
	}
	request := sketchRequest{Kind: "video", Seconds: 3, Prompt: "深蓝星空，一轮金色月亮从轻轻起伏的海面升起。请用简洁的 40 行左右 JS 实现。"}
	data, _ := json.Marshal(request)
	b, _ := json.Marshal(modelInput{Provider: "codex", Kind: "studio", Context: string(data)})
	w := httptest.NewRecorder()
	writeAnalysis(w, httptest.NewRequest("POST", "http://localhost/control/analysis", strings.NewReader(string(b))))
	var response map[string]string
	if json.Unmarshal(w.Body.Bytes(), &response) != nil || !strings.Contains(response["text"], "function frame") {
		t.Fatal(response["error"])
	}
	t.Log("model and output bytes", response["model"], len(response["text"]))
	if err := os.MkdirAll(".work", 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(".work/studio-response.txt", []byte(response["text"]), 0600); err != nil {
		t.Fatal(err)
	}
}
