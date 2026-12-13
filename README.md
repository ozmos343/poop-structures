# poop structures

a live-coding music dsl where notes and audio are both first-class citizens, written to be used every day — a song a day, in a language worth enjoying.

the name is a typo for "loop structures" that was funnier than the original and therefore kept. canon.

status: spec seed only, no implementation yet. the whole idea, oz's decisions separated from tacitus's proposals, lives in [SPEC.md](SPEC.md).

the short version: programmatic for real (loops, conditionals, functions), live coding first for algomusic, recording a set by streaming to a file, finished files declared by preamble and rendered deterministically, freeze/bake that captures a sound as a precomputed sample *with its timing metadata attached* so it stays explorable like it was still being synthesized. client-side javascript, runs basically anywhere, lives or dies by its ide and its expressiveness.
