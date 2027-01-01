# lk-trainer

A self-paced piano trainer for the Casio LK-S450. One Go binary serves the UI, fonts and ten starter songs. It works offline on a home LAN. No external Go modules, frontend build or CDN required.

![Petit Papa Noël in Wait Mode with both hands, numbered finger guides and French solfège](docs/lk-trainer.png)

## Run

With Go 1.27 or newer, run `go run .` and open [localhost:8080](http://localhost:8080) in Chrome. Tap a glowing key to try it without MIDI.

```sh
CGO_ENABLED=0 go build -o lk-trainer .
./lk-trainer -addr :8080
```

To cross-compile for Linux, use `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o lk-trainer-linux .` or change `amd64` to `arm64`. Copy just the binary. Run `go test ./...` for the HTTP tests and optionally `node --test tests/*.test.mjs` with Node 22+ for the parser and practice tests.

## Android and MIDI

[Web MIDI](https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API) needs a secure context. Choose one connection method.

- **Localhost** — With the server running and the tablet connected through [ADB](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server), run `adb reverse tcp:8080 tcp:8080`. Open `http://localhost:8080` on the tablet. Keep ADB connected. Wireless debugging can free the USB port for the piano.
- **LAN** — Use a certificate trusted by the tablet that covers the server’s LAN address. For example, with [mkcert](https://github.com/FiloSottile/mkcert#mobile-devices), replace the sample IP below, install only the public `rootCA.pem` from `mkcert -CAROOT` as a trusted CA on your own tablet, and keep private keys on the host. Open `https://192.168.1.20:8080` in Chrome.

```sh
mkcert -cert-file cert.pem -key-file key.pem 192.168.1.20 localhost
./lk-trainer -tls-cert cert.pem -tls-key key.pem
```

1. Connect **USB TO HOST** on the keyboard to the device running Chrome using a USB data cable and a host adapter if needed.
2. Select **MENU → SETTING → MIDI In Navigate → Listen**. The [LK-S450 guide, page EN-148](https://support.casio.com/storage/en/manual/pdf/EN/008/LKS450_usersguide_EN.pdf#page=149) lists the defaults as **04** for right hand and **03** for left hand.
3. Tap **Connect MIDI** once after opening or reloading the page. Allow access if prompted. **Hardware Setup** lets you select ports, match navigation channels or turn all notes off. Settings are saved in this browser.
4. Choose a song and tap **Start**. Play the mint right-hand keys or pink left-hand keys. Each chord waits for all its notes, in any order. Tap **Wait Mode** to adjust the 200 ms pause between steps. **ABC** switches to French solfège or hides labels.

Choose a level under **Wait Mode**. **Beginner** lights each target on the Casio from the start. In **Advanced**, follow the on-screen notes first. If you play a wrong note, only the keys still needed for that step light up. The next step starts with the lights off. You can switch levels mid-song, and the browser remembers your choice.

Tap **Finger guide** on any starter song with either hand or both. Place your fingers over the numbered keys, from thumb (1) to pinky (5). Play the yellow finger. An arrow shows when to move your hand. When both parts share a key, as in **Au clair de la lune**, follow the right-hand guide and press the key once. Tap the illustration to hide it until a mistake or a position change, or tap **Show hand** to bring it back. The keyboard reports which key you pressed, so finger choice is a suggestion.

**Wait Mode → Keep screen on** is enabled by default. While playing, including while waiting for a note, **Active** means the browser is keeping the screen awake. Pausing, leaving the page or finishing the song releases the [screen wake lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API). If you see **Unavailable**, check that you're using trusted HTTPS or localhost and that battery saver is off, then pause and resume to retry.

Guide lights are silent by default. Keep **Local Control** on to hear your own playing. Enable **Hardware Setup → Play guide notes on the keyboard** to hear the guide too. The speaker button controls the touch piano separately.

Silent mode sets [MIDI expression (CC11)](https://www.casio.com/content/dam/casio/global/support/manuals/electronic-musical-instruments/pdf/2022/mutual/CTS400_410_LKS450_MIDI_EN.pdf#page=8) to zero on the active navigation channels. Pausing, restarting or finishing restores expression to 127. Reserve these channels for the trainer while practicing.

### Reconnect MIDI on Android

- Keep the page open when changing songs or reconnecting the USB cable. If the keyboard stops responding, tap **Hardware Setup → Reconnect MIDI**, close the panel and tap **Resume**. This reopens the ports using the same browser session and keeps your place in the song.
- The touch piano works without requesting MIDI. Leaving the page releases the ports and removes the app’s event handlers. Chrome manages the underlying Android listeners, which can still accumulate across page loads.
- If **MIDI couldn’t start** appears even with permission granted, save any unfinished work in Chrome. Go to **Settings → Apps → Chrome → Force stop**, then reopen LK Trainer. This releases Chrome’s MIDI listeners. Leave the browser data and certificates in place.
- If **MIDI connected** appears but the keys stay dark, check **Beginner** mode, **Key Light → On** and **MIDI In Navigate → Listen**, especially after a keyboard restart. Tap **Pause** and **Resume** to send the guide notes again.

## Add songs

Drop a MIDI file onto the page or tap **Import MIDI**. Browser imports stay on the device until reload. Formats 0 and 1 are supported. **Tracks** lets you change the suggested hands, split a part at middle C, or skip it. The trainer groups onsets within 1/32 of a beat and leaves the pace to the player.

For a shared library, run `./lk-trainer -songs-dir ./songs` with an existing directory. Open the song picker to refresh. `GET /api/songs` lists embedded songs and top-level `.mid` and `.json` files with their titles and URLs. Use a dedicated folder on a trusted network since anyone with access to the server can read these songs.

JSON files contain an array of steps. A number is a right-hand note, an array is a chord, and an object assigns notes to either hand. Use MIDI pitches 0–127, with 60 for middle C.

```json
[60, [60, 64], {"left": 48, "right": [64, 67]}, {"left": 55}]
```

For optional finger hints, add a `rightThumb` or `leftThumb` MIDI pitch to a step. Each marker places that hand on five consecutive white keys extending out from the thumb until the next marker. See [Frère Jacques](static/songs/Fr%C3%A8re%20Jacques.json) for an example.

For black keys or wider reaches, use `rightKeys` or `leftKeys` with five pitches ordered from thumb to pinky. For example, `{"right":62,"rightKeys":[62,63,64,65,67]}` puts the right thumb on D and the index finger on D♯. Each hand keeps its position until its next marker.

## Credits

Five starter songs simplify public-domain melodies in C with easy left-hand cues. Sources include Weckerlin’s 1870 [Frère Jacques](https://fr.wikisource.org/wiki/Chansons_et_rondes_enfantines/Fr%C3%A8re_Jacques) and [Au clair de la lune](https://fr.wikisource.org/wiki/Chansons_et_rondes_enfantines/Au_clair_de_la_lune), Widor’s 1883 [Ah ! vous dirai-je, maman](https://imslp.org/wiki/Vieilles_Chansons_et_Danses_pour_les_Petits_Enfants_%28Folk_Songs%2C_French%29) for Twinkle Twinkle Little Star, [Beethoven’s Ninth, Schott, 1826](https://digital.library.sydney.edu.au/nodes/view/15447) for Ode to Joy, and the [Good Night chorus in Carmina Yalensia, 1867](https://upload.wikimedia.org/wikipedia/commons/e/e4/Carmina_Yalensia_-_a_complete_and_accurate_collection_of_Yale_College_songs_-_with_piano_accompaniment_%28IA_carminayalensiac00garr%29.pdf#page=53) for Mary Had a Little Lamb.

**Happy Birthday** uses the Hill sisters’ melody from [“Good Morning and Birthday Song,” No. 16 in The Everyday Song Book (1922)](https://commons.wikimedia.org/wiki/File:The_Everyday_Song_Book_-_1922_-_Good_Morning.png). The trainer transposes it to C major and adds nine optional bass notes. Start with your right thumb on the G (Sol) below middle C.

**Mario Bros (Easy)** uses the opening 18 bars of the piano track in the supplied `mario.mid`. The right hand plays 74 single notes an octave lower. Start with your thumb on middle C (Do) and play E (Mi) with your middle finger. The 14 optional bass cues use just three white keys in one hand position.

**Petit Papa Noël** adapts the first refrain from the supplied `Chanson_De_Noel_Petit_Papa_Noel.mid`. It uses 58 melody notes and 17 optional bass notes, all on white keys.

**The Entertainer (Easy)** adapts the first 16-bar theme from [Scott Joplin’s 1902 first edition, pages 2–3](https://s9.imslp.org/files/imglnks/usimg/8/80/IMSLP02607-Joplin_-_The_Entertainer.pdf#page=2). Start on D (Ré) just above middle C. Play one melody note at a time, moving your hand freely between E and the higher C. The 12 optional bass notes use only C and G.

**Zelda Theme (Easy)** adapts bars 33–52 of the supplied `zelda.mid` into 92 single-note melody steps with 18 optional left-hand cues. Both hands fit within the two octaves shown on the tablet.

Fredoka and Nunito are bundled under the [SIL Open Font License](static/fonts/).
