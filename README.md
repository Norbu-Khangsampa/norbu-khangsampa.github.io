# Portfolio

My personal site: [norbu-khangsampa.github.io](https://norbu-khangsampa.github.io/)

![Illustration of my projects on a workbench: the hovercraft, an Arduino, a Raspberry Pi with a camera, a motor and a PID plot](assets/hero-bench.svg)

It shows my projects in Mechatronics Engineering at Kent State:

- [Motor control watchdog](https://norbu-khangsampa.github.io/projects/motor-testbed.html) ([code](https://github.com/Norbu-Khangsampa/arduino-motor-watchdog))
- [Hovercraft competition](https://norbu-khangsampa.github.io/projects/hovercraft.html)
- [Pi Sentinel camera tracker](https://norbu-khangsampa.github.io/projects/pi-sentinel.html) ([code](https://github.com/Norbu-Khangsampa/pi_sentinel))
- [PID speed control in MATLAB](https://norbu-khangsampa.github.io/#pid-project) ([code](https://github.com/Norbu-Khangsampa/MATLAB_PROJECTS))

## Run it locally

It's plain HTML, CSS and JavaScript, so there's nothing to install or build.
From this folder:

```bash
python -m http.server 8000
```

Then open <http://localhost:8000>.

## Files

- `index.html`: the home page
- `projects/`: one page per project
- `css/` and `js/`: styles, plots and simulators
- `assets/`: photos, videos, fonts and my resume
- `scripts/`: the PID numbers, the bench illustration and a design check

GitHub Pages publishes the `main` branch.
