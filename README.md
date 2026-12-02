# PC Runner

PC Runner is a standalone Windows game for watching a solver play toward 100 consecutive perfect clears. It deals seven-piece bags, previews the next five pieces, and lets the solver hold, move, rotate and drop pieces on the board. The solver considers the piece it can save for the next clear.

## Play

1. Download **PC-Runner-Windows.zip** from [Releases](https://github.com/4onv/pc-runner/releases) and extract the entire ZIP.
2. Double-click **PC Runner.exe**. Keep the launcher window open while you play. The game opens in your browser.
3. Start autoplay with **F8** or the play button. Use the same control to pause or resume. Click the shortcut control to record another key or key combination.

The first deal uses seed 100. Choose **New deal** for another seven-bag sequence. The bot targets 1.75 pieces per second. Complicated moves and time spent searching can lower its measured speed. A deal ends at 100 clears or when the solver runs out of playable continuations.

The launcher serves the bundled board and solver at a loopback address. Once extracted, the game works offline. Close the launcher to shut down the local server. The [Jstris companion extension](https://github.com/4onv/jstris-pc-sideboard) is a separate project.

## Build from source

Run `powershell -ExecutionPolicy RemoteSigned -File .\Build-Launcher.ps1` from this directory on Windows with .NET Framework 4.x installed. The launcher executable and the `app` directory belong next to each other. Use a current version of Edge or Chrome.

## Solver and data

PC Runner uses the save-aware solver from [PC Sideboard](https://github.com/4onv/jstris-pc-sideboard/tree/v0.3.0/pc-sideboard). It sees the active piece, hold, earlier draws, and five previews. It replans after every lock. Search limits and unknown future pieces affect which deals it can finish.

- Opening trees from [MonkieeBoi/pc](https://github.com/MonkieeBoi/pc/tree/5ed25e63b0bc63d7384849a29687ed5a9582b3ef).
- Field graph and composition weights from [Hydra](https://github.com/randomidiot13/hydra/tree/79e49106c6dbf9e49ab14c73033e2568f8155d13). Its [license](app/solver/Hydra-LICENSE.txt) is included.
- Save values derived from [zxcl-pc-jstris-tbp](https://github.com/muse918/zxcl-pc-jstris-tbp/tree/a4964a36a7cc5b1a54d83c080097b487c880fe48).
