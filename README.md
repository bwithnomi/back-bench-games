# Hand Cricket

The classroom game, in the browser. Throw a number from 1 to 6 at the same time as your opponent. If the numbers match, the batter is out. If not, the batter scores what they threw. A thumb 👍 is 6.

- Play a friend online with a 4-letter room code or an invite link
- Practise against the computer
- Choose 1, 2, 3, 5 or 10 wickets
- Ball-by-ball scoresheet, grouped in overs

## How it works

It's a static site: `index.html`, `style.css` and `game.js`, with no build step and no backend. Online games pass their messages through two free public MQTT relays ([EMQX](https://www.emqx.com/en/mqtt/public-mqtt5-broker) and [HiveMQ](https://www.hivemq.com/mqtt/public-mqtt-broker/)) over secure WebSockets (see `relay.js`), so players on any two networks can connect. Messages go through both relays at once, so the game keeps working if one is down. They carry only the moves and the names players type. The room creator's browser runs the match and keeps each player's throw hidden until both have thrown.

## Run locally

```bash
python3 -m http.server 5173
```

Then open http://localhost:5173.

## Deploy

Import this repository on [Vercel](https://vercel.com/new) and deploy with the default settings. There's nothing to configure.
