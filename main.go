package main

import (
	"embed"
	"encoding/json/v2"
	"flag"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"path"
	"slices"
	"strings"
	"time"
)

//go:embed static
var assets embed.FS

func main() {
	addr := flag.String("addr", ":8080", "HTTP(S) listen address")
	cert := flag.String("tls-cert", "", "TLS certificate file (Web MIDI needs trusted HTTPS or localhost)")
	key := flag.String("tls-key", "", "TLS private key file")
	dir := flag.String("songs-dir", "", "optional directory of .mid and .json songs")
	flag.Parse()

	if (*cert == "") != (*key == "") {
		log.Fatal("supply both -tls-cert and -tls-key to enable HTTPS")
	}
	var songs *os.Root
	if *dir != "" {
		var err error
		songs, err = os.OpenRoot(*dir)
		if err != nil {
			log.Fatal(err)
		}
		defer songs.Close()
	}

	server := &http.Server{
		Addr:              *addr,
		Handler:           newHandler(songs),
		ReadHeaderTimeout: 5 * time.Second,
	}
	if *cert != "" {
		log.Printf("lk-trainer listening on %s (HTTPS)", *addr)
		log.Fatal(server.ListenAndServeTLS(*cert, *key))
	}
	log.Printf("lk-trainer listening on %s (HTTP). For Web MIDI use localhost or configure trusted HTTPS.", *addr)
	log.Fatal(server.ListenAndServe())
}

type song struct {
	Title   string `json:"title"`
	URL     string `json:"url"`
	Builtin bool   `json:"builtin"`
}

func isSong(name string) bool {
	switch strings.ToLower(path.Ext(name)) {
	case ".mid", ".json":
		return true
	}
	return false
}

func listSongs(dir fs.FS, prefix string, builtin bool) ([]song, error) {
	entries, err := fs.ReadDir(dir, ".")
	if err != nil {
		return nil, err
	}
	var songs []song
	for _, entry := range entries {
		name := entry.Name()
		if entry.Type().IsRegular() && isSong(name) {
			songs = append(songs, song{
				Title:   strings.TrimSuffix(name, path.Ext(name)),
				URL:     prefix + url.PathEscape(name),
				Builtin: builtin,
			})
		}
	}
	return songs, nil
}

func newHandler(extra *os.Root) http.Handler {
	static, err := fs.Sub(assets, "static")
	if err != nil {
		panic(err)
	}
	songFiles, err := fs.Sub(assets, "static/songs")
	if err != nil {
		panic(err)
	}
	builtins, err := listSongs(songFiles, "/songs/", true)
	if err != nil {
		panic(err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/songs", func(w http.ResponseWriter, r *http.Request) {
		songs := builtins
		if extra != nil {
			files, err := listSongs(extra.FS(), "/api/songs/", false)
			if err != nil {
				http.Error(w, "Cannot read song directory", http.StatusInternalServerError)
				return
			}
			songs = slices.Concat(builtins, files)
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		if err := json.MarshalWrite(w, songs); err != nil {
			log.Printf("write song list: %v", err)
		}
	})
	mux.HandleFunc("GET /api/songs/{name}", func(w http.ResponseWriter, r *http.Request) {
		name := r.PathValue("name")
		if extra == nil || !isSong(name) || strings.ContainsAny(name, `/\`) {
			http.NotFound(w, r)
			return
		}
		info, err := extra.Lstat(name)
		if err != nil || !info.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFileFS(w, r, extra.FS(), name)
	})
	mux.Handle("GET /", http.FileServerFS(static))

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		switch strings.ToLower(path.Ext(r.URL.Path)) {
		case ".mid":
			w.Header().Set("Content-Type", "audio/midi")
		case ".js":
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		case ".json":
			w.Header().Set("Content-Type", "application/json")
		case ".woff2":
			w.Header().Set("Content-Type", "font/woff2")
		}
		mux.ServeHTTP(w, r)
	})
}
