package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestFilmMaterialLimits(t *testing.T) {
	makeInput := func(text ...string) string {
		sources := make([]map[string]string, len(text))
		for i, s := range text {
			sources[i] = map[string]string{"title": "材料", "text": s}
		}
		raw, err := json.Marshal(map[string]any{"scope": "节选", "sources": sources})
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	full := strings.Repeat("雨", 4000)
	for _, tc := range []struct {
		name, input string
		want        bool
	}{
		{"single", makeInput("一段文字"), true},
		{"adaptive", `{"depth":"auto","suggestedScenes":[22],"sources":[{"text":"内容"}]}`, true},
		{"bad mode", `{"depth":"write code","sources":[{"text":"内容"}]}`, false},
		{"missing item", `{"suggestedScenes":[3],"sources":[{"text":"a"},{"text":"b"}]}`, false},
		{"too many scenes", `{"suggestedScenes":[46,22],"sources":[{"text":"a"},{"text":"b"}]}`, false},
		{"compilation", makeInput(full, full, full), true},
		{"oversize", makeInput(full, full, full+"点"), false},
		{"empty", makeInput(), false},
		{"blank", makeInput("a", " \n\t"), false},
		{"too many", makeInput("a", "b", "c", "d"), false},
		{"private field", `{"sources":[{"path":"file","text":"a"}]}`, false},
		{"extra data", makeInput("text") + "{}", false},
		{"invalid", `{"sources":[null]}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := validFilm(tc.input); got != tc.want {
				t.Fatalf("validFilm = %v, want %v", got, tc.want)
			}
		})
	}
	if rulesFor("film") != filmRules || rulesFor("paper") == filmRules {
		t.Fatal("paper review and video script prompts must be separate")
	}
}
