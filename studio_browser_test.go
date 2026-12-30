package main

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"testing"
)

// scripts/test-studio.cjs starts only this test in a subprocess. Exercise
// the embedded web assets and production CSP without any desktop session.
func TestStudioBrowserServer(t *testing.T) {
	if os.Getenv("STUDIO_BROWSER_TEST") != "1" {
		t.Skip("run via scripts/test-studio.cjs")
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	srv := server(addr, "/", nil)
	assetsOnly := srv.Handler
	srv.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch p := r.URL.Path; {
		case p == "/sources":
			jsonReply(w, []any{})
		case strings.HasPrefix(p, "/board/"):
			jsonReply(w, map[string]any{"Items": []any{}})
		case strings.Count(p, "/") > 1:
			http.NotFound(w, r)
		default:
			assetsOnly.ServeHTTP(w, r)
		}
	})
	fmt.Println("http://" + addr)
	go func() {
		io.Copy(io.Discard, os.Stdin)
		srv.Close()
	}()
	if err := srv.Serve(l); err != http.ErrServerClosed {
		t.Fatal(err)
	}
}
