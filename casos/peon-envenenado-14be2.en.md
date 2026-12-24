# Poisoned Pawn: 14.Be2, the move masters don't play

*[Versión en español](peon-envenenado-14be2.md)*

In the main line with 10.f5, masters reach this position and always reply 14.Bxf6: all 535 games in the database I checked. The quiet alternative **14.Be2** does not appear once.

It is not a novelty and it does not improve on theory: people already play it online, and Black equalises with accurate replies. Its interest is practical. It demands precision right away, and almost one in four replies by strong online players loses.

![Position after 14.Be2](peon-envenenado-14be2.png)

```
1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6 6.Bg5 e6 7.f4 Qb6 8.Qd2 Qxb2
9.Rb1 Qa3 10.f5 Nc6 11.fxe6 fxe6 12.Nxc6 bxc6 13.e5 dxe5 14.Be2
```

**FEN:** `r1b1kb1r/6pp/p1p1pn2/4p1B1/8/q1N5/P1PQB1PP/1R2K2R b Kkq - 1 14`

## What players do

Games after 14.Be2 in the Lichess explorer, checked on 24 December 2026:

| Database | Games |
|---|---|
| Masters | 0 (of 535 reaching the previous position) |
| Tournament broadcasts | 1, won by Black |
| Lichess, 2200 and above | 245 |

On Lichess, White wins 56.3% after 14.Be2 and 59% after the usual 14.Bxf6, so **the statistics do not show that 14.Be2 scores better**.

## Black's replies

Evaluations are from Stockfish 19, from White's point of view. Frequency is out of those 245 games.

| Reply | Games | Evaluation | What happens |
|---|---|---|---|
| 14...Be7 | 145 | 0.00 | After 15.Bxf6 it reaches a position masters already know |
| **14...Qd6** | 30 | 0.00 | The independent equaliser |
| 14...Nd5 | 6 | +0.59 | White presses |
| 14...Qc5 | 9 | +1.29 | 15.Bxf6 gxf6 16.Ne4 Qd4 17.Nxf6+ |
| 14...Bb4 | 24 | +4.94 | 15.Rb3 Qa5 16.Bxf6 gxf6 17.Bh5+ Ke7 18.O-O |
| 14...h5 | 14 | +5.59 | 15.Bd3 Be7 16.Bg6+ Kf8 17.O-O |
| 14...Bc5 | 12 | +6.35 | 15.Bxf6 O-O 16.Rb3 Qa5 17.Ne4 |

The last four add up to 59 of 245 games, 24%. 14...Qa5 (4 games) and 14...Bd7 (1) were not evaluated.

## The critical line: 14...Qd6 15.Qe3

White avoids the queen trade. Here comes another trap: the most natural developing move loses.

- **15...Be7? 16.Bxf6! Bxf6 17.Ne4 Qe7 18.Nxf6+ Qxf6 19.Qe4** (+2.10). The best defence is 19...Bd7.
  - If Black castles, **19...O-O 20.Rf1!** wins: 20...Qd8 21.Rxf8+ Kxf8 22.Qxh7 (+4.87). It is the only move: grabbing on c6 loses, 20.Qxc6?? Qf2+ 21.Kd1 Bd7, and the second best, 20.Bd3, only equalises.
- **15...Nd5? 16.Qf3** (+1.87), with Ne4 to follow.
- **15...Qc5** and **15...Qd4** hold the balance (0.00).

After 15...Qd4 16.Qg3, Stockfish gives 16...Bb4 (0.00) and 16...a5 (-0.12). Against 16...a5 the only good move is 17.Rd1; the alternative 17.Rb3 drops to -1.20.

**Possible novelty:** 16...a5 has no games in any of the three databases. That is a hint, not proof: correspondence, engine or recent games may be missing. Only 7 online games had reached 16.Qg3, so its absence is not very surprising.

## Conclusion

- **As White:** a surprise weapon, mainly for faster time controls. There is no advantage against 14...Qd6 and accurate play.
- **As Black:** just remember 14...Be7 or 14...Qd6. In the latter case, do not answer 15.Qe3 with 15...Be7.

## How it was done

With this project, [gambit-agent-mcp](../README.md), running in the cloud with native Stockfish 19 on 4 threads:

1. A 90-second automatic sweep went through 205 Poisoned Pawn positions. It compared the masters database with evaluations stored on Lichess and flagged acceptable moves that masters hardly ever play.
2. 14.Be2 was picked from that list.
3. It was checked with seven Stockfish runs: 6 minutes in total, at depths from 24 to 35.

| Position | Time | Depth |
|---|---|---|
| After 14.Be2, seven replies | 75 s | 24 |
| After 14...Be7 | 30 s | 34 |
| After 14...Qd6 | 60 s | 35 |
| After 15.Qe3 | 60 s | 29 |
| After 15...Be7 | 30 s | 29 |
| After 16.Qg3 | 45 s | 31 |
| After 16...a5 | 60 s | 35 |

The 14...Be7 evaluation is from its dedicated run; the shallower seven-way comparison gave +0.50. To repeat the main comparison:

```sh
sh tool.sh analizar_motor '{"fen":"r1b1kb1r/6pp/p1p1pn2/4p1B1/8/q1N5/P1PQB1PP/1R2K2R b Kkq - 1 14","segundos":75,"candidatas":["Qd6","Be7","Nd5","Qc5","Bb4","Bc5","h5"]}'
```

The 19...O-O defence was added the same day, prompted by a reader's question, with two more 25-second runs (depths 24 and 26).

Numbers may vary slightly between runs. Evaluations and variations come from the engine and game counts from the databases. An AI wrote the explanations from that data.
