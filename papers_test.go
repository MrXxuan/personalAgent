package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestPaperTopics(t *testing.T) {
	for raw, want := range map[string]string{
		"Sample    phrase": `all:"Sample phrase"`,
		"C++ & C#":         `all:"C++ & C#"`,
		"cat:astro-ph.EP":  "cat:astro-ph.EP",
		"stat.AP":          "cat:stat.AP",
		"cat:quant-ph":     "cat:quant-ph",
		"cond-mat.str-el":  "cat:cond-mat.str-el",
	} {
		if got := paperQuery(raw); got != want {
			t.Errorf("query %q: got %q, want %q", raw, got, want)
		}
	}
	encode := func(topics ...paperTopic) string {
		data, _ := json.Marshal(map[string]any{"topics": topics})
		return string(data)
	}
	valid := paperTopic{strings.Repeat("测", 40), strings.Repeat("a", 100)}
	if _, err := readPaperTopics(strings.NewReader(encode(valid))); err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{
		"", "{}", `{"topics":[]}`, `{"unknown":1}`, encode(valid) + "{}",
		encode(paperTopic{" ", "x"}), encode(paperTopic{"甲", " "}),
		encode(paperTopic{valid.Label + "测", "x"}), encode(paperTopic{"甲", valid.Query + "a"}),
		encode(paperTopic{"甲", "cat:"}), encode(paperTopic{"甲", "http://example.com"}),
		encode(paperTopic{"甲", `word" OR all:"other`}), encode(paperTopic{"乙", "x&max_results=500"}),
		encode(paperTopic{"<tag>", "word"}), encode(paperTopic{"甲", "word\nnext"}),
		encode(paperTopic{"甲", "x"}, paperTopic{"乙", "X"}), encode(valid, valid),
		encode(paperTopic{"1", "a"}, paperTopic{"2", "b"}, paperTopic{"3", "c"},
			paperTopic{"4", "d"}, paperTopic{"5", "e"}, paperTopic{"6", "f"}, paperTopic{"7", "g"}),
	} {
		if _, err := readPaperTopics(strings.NewReader(raw)); err == nil {
			t.Errorf("accepted invalid topic input %q", raw)
		}
	}
}

// Synthetic metadata, with identifiers generated only for parser tests.
func TestPaperBoard(t *testing.T) {
	now := time.Date(2080, 1, 10, 12, 0, 0, 0, time.UTC)
	id := func(n int) string { return fmt.Sprintf("%s.%05d", now.Format("0601"), n) }
	pub := func(days int) string { return now.AddDate(0, 0, days).Format(time.RFC3339) }
	entry := func(code string, days int) string {
		return fmt.Sprintf(`<entry><id>http://arxiv.org/abs/%s</id><title>Title %s</title><summary>Text</summary><published>%s</published><author><name>Tester</name></author></entry>`, code, code, pub(days))
	}
	data := []byte(`<feed xmlns="http://www.w3.org/2005/Atom">` +
		entry(id(1)+"v1", -4) + entry(id(1)+"v2", -4) + entry(id(2), -2) +
		entry("bad-link", -2) + entry(id(3), 1) + entry(id(4), -91) + "</feed>")
	topics := []paperTopic{{"甲", "a"}, {"乙", "b"}, {"丙", "c"}}
	load := func(query string) ([]byte, error) {
		switch query {
		case "a":
			return data, nil
		case "b":
			return []byte("<feed/>"), nil
		default:
			return nil, errors.New("offline")
		}
	}
	b, err := paperBoard(topics, load, now)
	if err != nil || len(b.Items) != 2 || b.Items[0].ID != id(2) || b.Items[1].URL != "https://arxiv.org/abs/"+id(1) ||
		b.Items[0].Category != "甲" || b.Items[0].Summary != "Text" || !strings.Contains(b.Note, "乙") || !strings.Contains(b.Note, "丙") {
		t.Fatalf("%+v %v", b, err)
	}
	if empty, err := paperBoard(topics[1:2], load, now); err != nil || empty.Items == nil || len(empty.Items) != 0 {
		t.Fatal("valid empty result", empty, err)
	}
	if _, err := paperBoard(topics[2:], load, now); err == nil {
		t.Fatal("failed source treated as empty results")
	}
	daily := fmt.Sprintf(`[{"paper":{"id":%q,"publishedAt":%q,"title":"Test A","authors":[{"name":"A"}]}},{"paper":{"id":%q,"publishedAt":%q,"title":"Test B"}}]`, id(5), pub(-4), id(6), pub(-1))
	b, err = paperBoard(nil, func(query string) ([]byte, error) {
		if query != "" {
			t.Fatal("unexpected default search")
		}
		return []byte(daily), nil
	}, now)
	if err != nil || len(b.Items) != 2 || b.Items[0].ID != id(5) || b.Items[0].Category != "综合热门" {
		t.Fatal("daily ordering or category", b, err)
	}
	long := strings.Repeat("文", 4000)
	data = []byte(strings.ReplaceAll(string(data), "<summary>Text", "<summary>"+long))
	b, err = paperBoard(topics[:1], load, now)
	if err != nil || len(b.Items) == 0 || b.Items[0].Summary != strings.Repeat("文", 3799)+"…" {
		t.Fatal("abstract truncation")
	}
}
