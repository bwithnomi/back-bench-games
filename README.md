# Back Bench

The games we played on the back bench, in the same ruled exercise book: **Hand Cricket** (`cricket.html`), **Dots and Boxes** (`dots.html`), **Zero Kaata** (`zero.html`), **Book Cricket** (`book.html`), **Badshah Wazir Chor Sipahi** (`badshah.html`), **Naam Jagah Janwar Cheez** (`njjc.html`) and **Phansi** (`phansi.html`). The home page (`index.html`) is the notebook's contents page and links to each game. Free to host on Vercel; online play goes through free public relays, with no server of our own.

## Hand Cricket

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

## Features

- Hand-drawn finger throws, with an "Ek, do, teen!" countdown before every reveal.
- House rules: overs limit, a fist that counts as 0, and no same number three times in a row.
- Milestone stamps and shouts: Anda (duck), Fifty, Century, Hat-trick, Last ball.
- Teases that change with the moment ("Chal nikal!" after a wicket, "Tukka tha!" after their six), bluffs ("Main 4 daalunga!") and paper balls you can throw at your friend; the computer answers back.
- "Jaldi kar!" nudge when your friend takes too long, then "Darr gaya?".
- "Bola tha na!": the bowler can secretly call a wicket (3 a match).
- Loser writes punishment lines, earns a nickname for the rematch, and gets a "Badla lena hai?" button; the winner writes one line on the loser's page in red pen.
- An Easy or Sneaky computer; Sneaky learns the numbers you like to throw.
- Your record and head-to-head tallies, kept in your browser.
- A shareable scorecard picture, drawn as a torn exercise-book page.
- A "Teacher!" button that hides the game behind a maths page (tap the page number to come back).


## Dots and Boxes

A second game in the same notebook, at `dots.html`: take turns joining two dots; close a box, write your initial in it and go again. Board 3×3, 4×4 or 5×5. Play a friend online (same free relays and rooms), pass the phone, or play the computer (easy or sneaky).

## Zero Kaata

Noughts and crosses, at `zero.html`: zeros in blue, crosses in red, and three in a row gets cut with a line. Play a friend online, pass the phone, or the computer (easy, or sneaky: plays properly but slips now and then). The other player starts the next game, and the score carries across games.

## Book Cricket

`book.html`, `book.js`, `book.css`. Flip a textbook open at random and read the left page number: its last digit is the score. 2, 4 and 6 are runs, 0 is out, 8 is a no-ball (1 run, flip again). Bat until you're all out (1, 2 or 3 wickets each), then the other side chases. The host's browser flips the book in online games, so both players see the same page. Same rooms, rejoin, teases and sounds as the other games.

## Badshah Wazir Chor Sipahi

`badshah.html`, `badshah.js`, `badshah.css`. Also known as Raja Mantri Chor Sipahi. Four chits: Badshah 1000, Wazir 800, Sipahi 500, Chor 0. The Badshah and the Wazir open theirs, and the Wazir guesses which of the other two is the Chor: right, and everyone keeps their points; wrong, and the Wazir's 800 goes to the Chor. 5 or 10 rounds, with a tally like the back of a copy.

Rooms take up to four people (the host plus three friends). The computer sits in any empty seat, and if a friend is away for 20 seconds while they're the Wazir, the computer guesses for them so the game never stalls. The host's browser deals, and each friend's browser is only sent its own chit plus the two open ones, so nobody can peek. Or play three computers.

## Naam Jagah Janwar Cheez

`njjc.html`, `njjc.js`, `njjc.css`. Name, place, animal, thing. Everyone gets the same letter and writes one of each; the first to fill all four shouts Stop! and it's pens down for everyone (or the round ends after 90 seconds). A good answer nobody else wrote is 10, one somebody else wrote too is 5, a blank or the wrong letter is 0, and in the review anyone can cut a wrong answer with the red pen. 3 or 5 rounds, no letter twice.

Rooms take two to four people, each on their own phone. Nobody's words are sent to the others until pens are down. What you've written survives a refresh. Or play two computers, who write from a small built-in desi word list (players are never checked against it).

## Phansi

`phansi.html`, `phansi.js`, `phansi.css`. Hangman, back-bench style. One of you writes a secret word and picks a hint (film, cricketer, city, food or anything); the other guesses letters. Each wrong letter draws one more stroke of the man: head, body, two arms, two legs. Six wrong and it's phansi. Find the word and the guesser gets the point; hang and the writer gets it. Then you swap. 2 or 4 words a match.

Online, the friend's browser is only ever sent the blanks while they're guessing. Pass the phone works too (look away while the other writes). The computer writes desi films, cricketers, cities and food; when it guesses, Easy slips often and Sneaky checks the words it knows, then reads letter pairs. Words it has never seen are hard for it, as they are for anyone with six guesses.
