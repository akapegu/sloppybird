# SlapBird

Flappy Bird, but you slap your MacBook to fly.

SlapBird uses your laptop's built-in accelerometer to detect physical taps on the chassis. Each slap makes the bird flap. Miss a pipe and you're done — slap harder next time.

## Demo

> Space bar and mouse clicks also work as fallback controls.

## Requirements

- **macOS** (Apple Silicon or Intel Mac with an accelerometer)
- **Node.js** v18+
- **Administrator access** — the accelerometer requires elevated privileges

## Getting Started

```bash
# 1. Clone the repo
git clone https://github.com/akapegu/slapbird.git
cd slapbird

# 2. Install dependencies
npm install

# 3. Launch the game
./start.sh
```

`start.sh` runs the Electron app directly. You'll be prompted for your admin password on first launch so the accelerometer detector can start.

## How It Works

1. The Electron app spawns a background process (`bin/slapdetect`) that reads raw accelerometer data from the macOS Sudden Motion Sensor.
2. When a slap is detected, the event is relayed to the game via a log file watcher.
3. The game renders on an HTML5 Canvas with a Flappy Bird-style mechanic — each slap = one flap.

## Controls

| Input | Action |
|---|---|
| **Slap the laptop** | Flap |
| Space bar | Flap (fallback) |
| Mouse click | Flap (fallback) |

## Sensitivity

The start screen has a sensitivity slider. Drag it to adjust how hard you need to slap:

- **Left** = more sensitive (lighter taps register)
- **Right** = less sensitive (harder slaps required)

## Project Structure

```
slapbird/
├── bin/
│   └── slapdetect        # Accelerometer detector binary (macOS)
├── src/
│   ├── main.js            # Electron main process
│   ├── preload.js         # IPC bridge
│   ├── index.html         # App shell
│   ├── style.css          # Styles
│   └── game.js            # Game engine (canvas)
├── start.sh               # Launch script
├── package.json
└── README.md
```

## Troubleshooting

**"slapdetect binary not found"**
Make sure `bin/slapdetect` exists and is executable: `chmod +x bin/slapdetect`

**Slaps not registering**
- The binary needs admin privileges. Make sure you entered your password when prompted.
- Try adjusting the sensitivity slider to the left (more sensitive).
- Slap the area around the trackpad — that's where the sensor is on most Macs.

**App doesn't close the detector**
If the detector process lingers after closing the app, kill it manually:
```bash
sudo killall slapdetect
```

## License

MIT
