# Murmur

[Play Murmur on Freenet](https://freenet.org/open?via=browser#xdvNNGKiAVq8ezFekiB6BVoBaTiUDbHUvQmYav4V6LP/)

Murmur is a multiplayer music playground built as a Freenet site. It tests how well Freenet contracts can keep players in sync. A shared room contract passes each player’s cursor, clicks and drawn lines to the others. Each browser makes the sound locally.

## Version 2, live

![Murmur v2: two players' lines crossing over a field of dots](screenshots/murmur-v2.png)

*Murmur v2. Your lines are white and other people’s are teal. Two test browsers, connected through a Freenet room.*

- **Click** to send a ripple through the dots.
- **Drag** to draw a line. It lands on the next beat and loops as a tune, then fades.
- **Right-click** one of your lines to remove it, or press and hold on a phone.
- **Cross someone else’s line** and the crossing chimes. It takes two people to make one.

[Build and test](BUILD.md)

## Version 1

![Murmur v1: two players sharing one instrument](screenshots/murmur-v1.png)

*Murmur v1. Two players share a field, and the ring between them marks the blend. Captured in two local windows.*

[Version 1 source](https://github.com/ianjamesburke/murmur/tree/ce30b905f239ad6a9acb42710a83ca88c4351df4)
