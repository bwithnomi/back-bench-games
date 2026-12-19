# Hand Cricket

The classroom game, in the browser. Throw a number from 1 to 6 at the same time as your opponent. If the numbers match, the batter is out. If not, the batter scores what they threw. A thumb 👍 is 6.

- Play a friend online with a 4-letter room code or an invite link
- Practise against the computer
- Choose 1, 2, 3, 5 or 10 wickets
- Ball-by-ball scoresheet, grouped in overs

## How it works

It's a static site: `index.html`, `style.css` and `game.js`, with no build step and no backend. Online games connect the two browsers directly over WebRTC using [PeerJS](https://peerjs.com/). The free public PeerJS server is only used to introduce the players. The room creator's browser runs the match and keeps each player's throw hidden until both have thrown.

## Run locally

```bash
python3 -m http.server 5173
```

Then open http://localhost:5173.

## Deploy

Import this repository on [Vercel](https://vercel.com/new) and deploy with the default settings. There's nothing to configure.
