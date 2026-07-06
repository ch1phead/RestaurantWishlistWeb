# Restaurant Wishlist

A small PWA for deciding where to eat with friends.

## What It Does

- Suggest a restaurant or cuisine.
- Vote for every option you would be happy with.
- Close or reopen the vote.
- Share the current state as a link.
- Remember recent suggestions locally on each device.

## Running Locally

```sh
python3 -m http.server 4174
```

Then open `http://localhost:4174`.

## Notes

This is a static app. The shared URL carries the current vote state, so the newest shared link is the source of truth.
