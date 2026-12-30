package main

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
)

type Board struct {
	AsOf  int64
	Note  string
	Items []Card
}

type Card struct {
	ID, Title, URL, Source, Category, Summary, Image, Metric, City, Stage string
	Date                                                                  int64
	Tags                                                                  []string
	Rank                                                                  int
	Score                                                                 float64
}

var publicClient = &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
	if len(via) > 3 || req.URL.Scheme != "https" || req.URL.Host != via[0].URL.Host {
		return http.ErrUseLastResponse
	}
	return nil
}}

func publicData(address string) ([]byte, error) {
	parsed, err := url.Parse(address)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" {
		return nil, fmt.Errorf("invalid public URL")
	}
	req, err := http.NewRequest("GET", address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "PersonalBrief/0.2 RSS Reader")
	res, err := publicClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("%s HTTP %d", parsed.Hostname(), res.StatusCode)
	}
	return io.ReadAll(io.LimitReader(res.Body, 12<<20))
}
