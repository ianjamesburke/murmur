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
RUSTFLAGS="--remap-path-prefix=$HOME=/build" \
  cargo build --release --locked --target wasm32-unknown-unknown
```

The room keeps the newest row for each of up to 32 browser tabs. A row is 387 bytes: a timestamp, a random tab ID, the cursor, the last click and up to five drawn lines. `src/room.js` describes the layout. It has no parameters.

Rows are not signed. The page only lets you remove your own lines, but the room does not enforce that. The page stops showing old rows, and Freenet may keep them for longer.

A contract's address comes from its compiled bytes. `--remap-path-prefix` keeps your home folder out of them, but a different toolchain or folder layout may still give a different address. The page does not need the contract to be rebuilt.
