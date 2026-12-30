package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"mime"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

//go:embed snapshots/*.json
var initial embed.FS

type dataset struct {
	sync.Mutex
	load   func() (Board, error)
	ttl    time.Duration
	cached Board
	run    chan struct{}
	last   time.Time
	stale  bool
	custom bool
}

var boards = map[string]*dataset{
	"jobs":   {load: collectJobs, ttl: 6 * time.Hour},
	"papers": {load: collectPapers, ttl: 6 * time.Hour},
	"games":  {load: collectGames, ttl: time.Hour},
	"anime":  {load: collectAnime, ttl: time.Hour},
}

func (d *dataset) snapshot(name string) (Board, bool) {
	d.Lock()
	defer d.Unlock()
	if d.cached.Items == nil && !d.custom {
		buf, _ := initial.ReadFile("snapshots/" + name + ".json")
		json.Unmarshal(buf, &d.cached)
	}
	return d.cached, d.stale
}
func (d *dataset) update(force bool) {
	d.Lock()
	if d.run != nil {
		wait := d.run
		d.Unlock()
		<-wait
		return
	}
	ttl := d.ttl
	if d.stale || force {
		ttl = 10 * time.Minute
	}
	if time.Since(d.last) < ttl {
		d.Unlock()
		return
	}
	d.run = make(chan struct{})
	before := d.cached
	d.Unlock()
	b, err := d.load()
	d.Lock()
	defer d.Unlock()
	defer func() { close(d.run); d.run = nil }()
	d.last = time.Now()
	d.stale = err != nil || !d.custom && len(b.Items) == 0
	if d.stale {
		return
	}
	if d.custom {
		// A successful query with zero matches is different from an outage.
		d.cached = b
		return
	}
	// Keep clear provenance when a provider has only returned a partial board.
	cats := map[string]bool{}
	for _, a := range b.Items {
		cats[a.Category] = true
	}
	if len(before.Items) > 0 && len(cats) > 0 {
		missing := map[string]bool{}
		for _, a := range before.Items {
			if cats[a.Category] || time.Since(time.UnixMilli(before.AsOf)) > 7*24*time.Hour {
				continue
			}
			missing[a.Category] = true
			b.Items = append(b.Items, a)
		}
		for cat := range missing {
			b.Note += fmt.Sprintf(" %s 使用 %s 的缓存。", cat, time.UnixMilli(before.AsOf).Format("2006-01-02"))
		}
	}
	d.cached = b
}

type paperCacheEntry struct {
	client string
	topics []paperTopic
	board  *dataset
}

var paperClientID = regexp.MustCompile(`^[0-9a-fA-F]{32}$`)
var paperCache struct {
	sync.Mutex
	entries []paperCacheEntry
}

// Custom boards are memory-only. Both the client and the entire normalized
// topic list must match. Never seed these boards from a shared snapshot.
func paperDataset(client string, topics []paperTopic) *dataset {
	paperCache.Lock()
	defer paperCache.Unlock()
	for _, entry := range paperCache.entries {
		if entry.client == client && slices.Equal(entry.topics, topics) {
			return entry.board
		}
	}
	if len(paperCache.entries) >= 32 {
		paperCache.entries = paperCache.entries[1:]
	}
	ds := &dataset{custom: true, ttl: 6 * time.Hour, load: func() (Board, error) {
		return paperBoard(topics, paperData, time.Now())
	}}
	paperCache.entries = append(paperCache.entries, paperCacheEntry{client, topics, ds})
	return ds
}

func customPapers(w http.ResponseWriter, r *http.Request) *dataset {
	if r.Header.Get("Origin") != "http://"+r.Host {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return nil
	}
	if kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || kind != "application/json" {
		http.Error(w, "expected application/json", http.StatusUnsupportedMediaType)
		return nil
	}
	client := r.Header.Get("X-Paper-Client")
	mode := r.URL.Query().Get("sync")
	if !paperClientID.MatchString(client) || (mode != "1" && mode != "normal" && mode != "force") {
		http.Error(w, "invalid paper request", http.StatusBadRequest)
		return nil
	}
	topics, err := readPaperTopics(http.MaxBytesReader(w, r.Body, 8192))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return nil
	}
	return paperDataset(client, topics)
}

func boardHandler(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/board/")
	ds, ok := boards[name]
	if !ok {
		http.NotFound(w, r)
		return
	}
	if r.Method == http.MethodPost {
		if name != "papers" {
			http.NotFound(w, r)
			return
		}
		ds = customPapers(w, r)
		if ds == nil {
			return
		}
	}
	b, stale := ds.snapshot(name)
	if r.URL.Query().Get("sync") != "" {
		ds.update(r.URL.Query().Get("sync") == "force")
		b, stale = ds.snapshot(name)
	}
	if len(b.Items) == 0 && (name != "papers" || stale) {
		http.Error(w, "no data", 503)
		return
	}
	jsonReply(w, struct {
		Board
		Stale bool
	}{b, stale})
}
