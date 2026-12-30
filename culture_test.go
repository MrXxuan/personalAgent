package main

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

func TestCultureCards(t *testing.T) {
	now := time.Date(2026, 12, 29, 11, 0, 0, 0, cultureZone)
	sample := cultureGame{ID: 123456, Name: "Game", TagIDs: []int{19, 122}}
	sample.Platforms.Mac = true
	sample.Release.Date = now.AddDate(0, 0, -5).Unix()
	labels := map[int]string{19: "动作", 122: "角色扮演"}
	c, ok := cultureSteamCard(sample, cultureChart{}, labels, now)
	if !ok || c.Category != "新发售" || c.Tags[0] != "动作" || c.Tags[2] != "macOS" {
		t.Fatal(c)
	}
	c, ok = cultureSteamCard(sample, cultureChart{Rank: 8, Last: 11, Peak: 123400}, labels, now)
	if !ok || c.Category != "热门游戏" || c.Rank != 8 || !strings.Contains(c.Summary, "上升 3") || c.Score != 123400 {
		t.Fatal(c)
	}
	sample.Release.Date = now.AddDate(0, 0, 2).Unix()
	if _, ok := cultureSteamCard(sample, cultureChart{}, labels, now); ok {
		t.Error("unreleased game")
	}
	sample.Type = 6
	if _, ok := cultureSteamCard(sample, cultureChart{Rank: 2}, labels, now); ok {
		t.Error("software counted")
	}
	s := cultureSubject{ID: 123, Title: "标题", Type: 2, Date: "2026-12-28", Platform: "TV"}
	future := s
	future.Date = "2026-12-31"
	adult := s
	adult.NSFW = true
	filtered := cultureFreshAnime([]cultureSubject{s, future, adult}, now)
	if len(filtered) != 1 || filtered[0].Title != "标题" {
		t.Fatal(filtered)
	}
}
func TestLiveCulture(t *testing.T) {
	if os.Getenv("CULTURE_LIVE") == "" {
		t.Skip("opt in with CULTURE_LIVE=1")
	}
	for name, fn := range map[string]func() (Board, error){"games": collectGames, "anime": collectAnime} {
		t.Run(name, func(t *testing.T) {
			b, e := fn()
			if e != nil {
				t.Fatal(e)
			}
			counts := map[string]int{}
			for _, c := range b.Items {
				counts[c.Category]++
				if c.URL == "" || !strings.HasPrefix(c.URL, "https://") || c.Title == "" {
					t.Fatal(c)
				}
			}
			fmt.Println(name, counts, b.Note)
			if len(counts) != map[string]int{"games": 2, "anime": 3}[name] {
				t.Fatal("incomplete lists")
			}
			out, err := json.MarshalIndent(b, "", " ")
			if err != nil {
				t.Fatal(err)
			}
			if err = os.WriteFile(".work/"+name+".json", out, 0600); err != nil {
				t.Fatal(err)
			}
		})
	}
}
