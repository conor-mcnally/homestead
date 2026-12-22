# Homestead

Your projects as a little town in the terminal. Every project in `~/code` is a building that grows as you work on it, Claude Code sessions bring settlers to live there, and the town remembers what changed while you were away.

```
                 forge                     ~ tooling ~
                 ┌─▀─┐                 kit
                 │¤ π│                ╱▲╲          bookmarks             notes
                 │ ☺ │               ╱   ╲            ╱▲╲      home      ┌─▀─┐
                 └─'─┘⚒              ──'──⚒          ╱   ╲ ┌──────▀─┐   │¤☺π│
                                                     ──'── │¤ ≡ ≡ ▬▬│   │ ☺@│
            almanac                                        │· ╥  ╥ ·│   └─'─┘⚒
            ┏━━━━━▀━┓  ψψψ                                 └───'────┘
            ┃¤ ≡  ·π┃  ψψψ                              ¡· · · · · · ·¡
            ▫ ╥  ·╥ ▫  ψψψ                              · ▤ · · · · Ω ·
            ┗━━━'━━━┛                                   · · · O · · · ·
                                garden                  ¡ · · · · · · ¡
                              ╔═══════▀═╗
                              ║¤ ≡·≡ ≡·π║
                              ║  ╥ ☺·╥··║
                              ▫·  ··    ▫
                             ⚑╚════'════╝
```

## Use it

```
npm link        # Node 20+, no dependencies

homestead           walk around your town
homestead still     one still picture of it, for anywhere that can't animate
homestead list      every building, how big it is and what it needs to grow
homestead log       the town's chronicle: everything that has happened

--season winter|spring|summer|autumn
--night, --day
```

In the town: arrow keys or drag to look around, click anything to see what it is, `tab` to visit each building, `h` to go home, `l` to read the noticeboard, `t` to try another time of day, `w` the weather, `n` to hide names, `q` to leave.

## How it grows

Commits, Claude Code sessions, merged pull requests and age build a project up: a staked plot, a tent, a hut, a cottage, a workshop, a hall, and finally a keep. A release flies a banner by the door, and reaching 1.0 puts up a statue in the square. Merged pull requests plant a garden. Tools (anything in `tooling/`, or that installs a command) hang a sign outside.

A settler moves in for every three sessions, up to four. What they're like comes from what Claude did there most: Builders edit, Scholars read, Tinkerers run commands, Scouts look things up, Planners keep the lists. They work by day, meet in the square in the evening and sleep at night, unless you're working on their project right now, in which case they're up with you. Now and then they walk over to visit a neighbour: mostly the projects their own project's sessions reached into, otherwise someone in the same district. That `@` is you, at whatever you're working on.

A project left alone for three weeks goes quiet: its door shuts and its settlers go away until you're back. Nothing is ever lost.

The town follows the real seasons and time of day: short winter days and snow, rain in autumn, fireflies on summer nights, lamps in the windows after dark.

## It remembers

Each visit opens with what happened while you were away, and the noticeboard in the square keeps the town's whole history, starting with every project's founding and release. If a commit lands while you're watching, you'll see it. The memory lives in `~/.config/homestead/world.json` (or `HOMESTEAD_STATE`). Delete it and the town is just the same; only its memories go.

Started Claude from your home folder, `~/code` or a folder like `tooling/` and then wandered into a project? That session counts for whichever project it spent most of its time in.

## Districts

Folders of projects (like `sites/`) become districts of their own, and projects at the top live around the square. Make your own in `~/.config/homestead/paths.json`:

```json
{ "Making things": ["blog", "tooling/site-kit"] }
```

Homestead only reads: git history and `~/.claude/projects`. Point it elsewhere with `HOMESTEAD_PROJECTS` and `HOMESTEAD_SESSIONS`.

`sketches/room.js` is a sketch for later: the room inside your house.
