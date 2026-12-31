# Build and test

Tested with Node 24.13.0 and Rust 1.94.1.

## Page

```sh
npm ci --ignore-scripts
npm test
```

`npm test` builds `dist/index.html`, one file with everything inside, then runs the unit tests. They use no network.

Open `dist/index.html` as a file to play alone or between tabs of the same browser. Nothing is sent to Freenet. **When a Freenet node serves the page, it joins the public room** set by `ROOM` in `src/room.js`. Change `ROOM` to your own contract before you publish a copy.

## Room contract

```sh
cd room
rustup target add wasm32-unknown-unknown
cargo test --locked
cargo build --release --locked --target wasm32-unknown-unknown
```

The room stores up to 32 rows of 15 bytes: a timestamp, a random tab ID, the instrument and a position. It has no parameters.

A contract's address comes from its compiled bytes. Those include dependency paths from the machine that built it, so your build may get a different address from the public room. The page does not need the contract to be rebuilt.

## Differences from the live page

This source leaves out the IT Technology logo and unused shared styles. It also adds licence notices to the built page. The JavaScript is the same.
