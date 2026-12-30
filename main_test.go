package main

import (
	"encoding/json/v2"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func get(t *testing.T, server *httptest.Server, path string, status int, mime string) string {
	t.Helper()
	res, err := server.Client().Get("http://trainer.test" + path)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != status {
		t.Errorf("GET %s = %s, want %d", path, res.Status, status)
	}
	if typ, _, _ := strings.Cut(res.Header.Get("Content-Type"), ";"); mime != "" && typ != mime {
		t.Errorf("GET %s Content-Type = %q, want %q", path, typ, mime)
	}
	data, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func catalog(t *testing.T, server *httptest.Server) []song {
	t.Helper()
	var songs []song
	if err := json.Unmarshal([]byte(get(t, server, "/api/songs", 200, "application/json")), &songs); err != nil {
		t.Fatal(err)
	}
	return songs
}

func TestEmbeddedApp(t *testing.T) {
	server := httptest.NewTestServer(t, newHandler(nil))
	for name, mime := range map[string]string{
		"/":                    "text/html",
		"/style.css":           "text/css",
		"/app.js":              "text/javascript",
		"/songs.js":            "text/javascript",
		"/midi-parser.js":      "text/javascript",
		"/practice.js":         "text/javascript",
		"/midi-session.js":     "text/javascript",
		"/hardware.js":         "text/javascript",
		"/wake-lock.js":        "text/javascript",
		"/piano.js":            "text/javascript",
		"/star.svg":            "image/svg+xml",
		"/planet.svg":          "image/svg+xml",
		"/sky.svg":             "image/svg+xml",
		"/cat.svg":             "image/svg+xml",
		"/fonts/fredoka.woff2": "font/woff2",
		"/fonts/nunito.woff2":  "font/woff2",
	} {
		body := get(t, server, name, 200, mime)
		if len(body) == 0 || (name == "/" && !strings.Contains(body, "app.js")) {
			t.Errorf("missing embedded content at %s", name)
		}
	}
	get(t, server, "/main.go", 404, "")
	get(t, server, "/api/songs/unknown.mid", 404, "")
}

func TestBuiltinSongs(t *testing.T) {
	server := httptest.NewTestServer(t, newHandler(nil))
	songs := catalog(t, server)
	if len(songs) != 9 {
		t.Fatalf("want nine starter songs, got %v", songs)
	}
	for _, s := range songs {
		if !s.Builtin || s.Title == "" {
			t.Errorf("bad song entry: %+v", s)
		}
		var steps []struct {
			Right int  `json:"right"`
			Left  *int `json:"left"`
		}
		data := get(t, server, s.URL, 200, "application/json")
		if err := json.Unmarshal([]byte(data), &steps); err != nil || len(steps) == 0 {
			t.Errorf("%s: expected a nonempty step array, got %q", s.Title, data)
			continue
		}
		hasLeft := false
		for i, step := range steps {
			if step.Right < 36 || step.Right > 96 || (step.Left != nil && (*step.Left < 36 || *step.Left > 96)) {
				t.Errorf("%s step %d: outside the LK-S450 key range %v", s.Title, i+1, step)
			}
			hasLeft = hasLeft || step.Left != nil
		}
		if !hasLeft {
			t.Errorf("%s has no left-hand practice notes", s.Title)
		}
	}
}

func TestSongsDirectory(t *testing.T) {
	dir := t.TempDir()
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	server := httptest.NewTestServer(t, newHandler(root))
	count := len(catalog(t, server))

	for name, data := range map[string]string{"A #1 & 2.MID": "MThd", "bébé.json": "[60]", "ignore.txt": "ignored"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(data), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := root.Mkdir("folder.mid", 0o700); err != nil {
		t.Fatal(err)
	}
	if err := root.Symlink("ignore.txt", "link.json"); err != nil {
		t.Fatal(err)
	}

	songs := catalog(t, server)
	if len(songs) != count+2 {
		t.Fatalf("wrong updated list: %v", songs)
	}
	midi, jsonSong := songs[count], songs[count+1]
	if midi.Builtin || midi.Title != "A #1 & 2" || get(t, server, midi.URL, 200, "audio/midi") != "MThd" {
		t.Errorf("bad MIDI entry: %+v", midi)
	}
	if jsonSong.Builtin || jsonSong.Title != "bébé" || get(t, server, jsonSong.URL, 200, "application/json") != "[60]" {
		t.Errorf("bad JSON entry: %+v", jsonSong)
	}
	for _, path := range []string{"ignore.txt", "folder.mid", "link.json", "..%2fother.mid", "missing.json"} {
		get(t, server, "/api/songs/"+path, http.StatusNotFound, "")
	}
	if err := root.Remove("bébé.json"); err != nil {
		t.Fatal(err)
	}
	if len(catalog(t, server)) != count+1 {
		t.Error("removed song still in catalog")
	}
}
