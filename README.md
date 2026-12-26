# Bus Driver

A 3D bus driving game for phones that runs entirely in the browser. Drive a city route, pull in at
each stop, open the doors, let people on and off, close the doors and carry on.

## Playing

| Control | Touch | Keyboard |
| --- | --- | --- |
| Requested speed | Lever on the left | Up / Down |
| Requested direction | Slider along the bottom | Left / Right |
| Doors | Open and Close buttons | Space |
| Horn | Horn button | H |

The bus works towards the speed and direction you ask for; the steering wheel shows where the
wheels actually are. With the direction slider centred, the bus straightens up along the street.
You can choose which side of the road to drive on from the start or pause screen.

## Running it

There is no build step and there are no dependencies, but ES modules need a web server:

    npm start        # then open http://localhost:8080

Any static host works. Every push to `main` runs the tests and, if they pass, deploys to GitHub Pages
(`.github/workflows/pages.yml`).

## Code

- `src/world.js`: the road grid, route finding, stops and kerbs
- `src/sim.js`: the game rules: bus physics, navigation, passengers, traffic, scoring
- `src/city.js`, `src/mesh.js`, `src/signs.js`: models for buildings, streets, vehicles, lettering
- `src/render.js`: a small WebGL 2 renderer
- `src/main.js`: controls, dashboard display, menus and the game loop
- `src/audio.js`: synthesised sounds

`world.js` and `sim.js` do not touch the browser, so `npm test` can drive whole routes with an
autopilot that uses only the player's controls. The numbers that set how the bus feels are at the
top of `sim.js`.
