# Talishar Replay

[简体中文](README.md) · [Download ZIP](https://github.com/luolb000/Talishar-Replay/archive/refs/heads/main.zip)

An unofficial offline viewer for Flesh and Blood matches recorded by [Talishar](https://talishar.net/). The interface is in Simplified Chinese. Card images are in English.

## Watch a replay

1. Download and **extract the project ZIP**. Keep the scripts, styles and media next to the HTML file.
2. Open `Talishar Replay.html` in Edge or Chrome.
3. Drag the **unextracted match ZIP** onto the page or choose **导入录像**. The viewer can display card names before you install the optional image library.

Replay files stay in your browser. They can contain both players’ names, hands and deck order. Hiding a hand on screen leaves the original ZIP and log intact. Please keep private replays out of public issues.

## Install English card images

Allow at least 500 MiB for the local cache. The first download is about 357 MiB. Only image updates need network access and Python 3.

On Windows, install [Python](https://www.python.org/downloads/), open PowerShell in the extracted directory and run the following command.

```powershell
python -m pip install -r requirements.txt
```

Double-click `Talishar Replay.cmd`. If Python is available as `py`, use `py -3 -m pip install -r requirements.txt` and `py -3 start.py` instead.

On macOS or Linux, run these commands from the project directory.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python start.py
```

In the newly opened page, click **更新卡图**. The launcher listens only on 127.0.0.1. Keep the terminal open until the scan finishes. If the browser does not open, use the address printed in the terminal.

GitHub supplies file names and checksums from Talishar's [CardImages](https://github.com/Talishar/CardImages) manifest. **All card faces come exclusively from `images.talishar.net`**. The updater rejects redirects and mismatched files. It keeps existing images on failure. Click again to retry. Keep `english/` when upgrading. The card back is drawn with CSS. Once installed, open the HTML file directly for offline playback.

## Controls and limits

- Click **全屏** or press F to enter full screen. Press F or Esc to exit. Playback controls move to the bottom. Click **回放面板** to see the log and more options.
- Press Space to play or pause. Enable **空格键单步前进** to advance one step with Space. Use the arrow keys to step backward or forward.
- Drag the slider, pick a turn by player, or change speed from 0.5× to 3×. At 1× each snapshot lasts one second. The replay does not reproduce the original thinking time.
- Hover over a square card on the board to see the full face. **切换视角** swaps seats, **隐藏对手手牌** hides the opposing hand, and **静音** mutes sounds.
- The gold number at the bottom left of a hero shows their Soul count. Before Teklovossen transforms, the number on each equipment stack includes the top card.
- Click either player's graveyard or banished zone to pause and browse all cards from top to bottom. Hover or tap to enlarge a card. Press Esc or click outside to close. **隐藏对手手牌** also hides the opponent's face-down banished cards.
- Hover over a combat chain number to preview that link. Click to pause and inspect it without seeking. The last number returns to the latest link. Power appears above defense. A chain overlay marks equipment still on the chain at the current replay step.
- When the replay prompts a player to put pitched cards on the bottom of their deck, gold outlines mark the cards returned in that step. Numbers show the order, starting at 1. If the next snapshot cannot confirm the order, only the available cards appear. **隐藏对手手牌** also conceals the opponent's pitch cards during this step.
- Drag the **堆叠** header to move the active layers. The top of the stack is on the right. Consecutive identical cards with the same controller share a count badge. Run the image updater to fetch nine additional step images from Talishar.
- Only V2 `state-snapshots` archives are supported, up to 64 MiB and 10,000 steps. If validation fails, download the original replay again. Some prompts, effects and animations may differ from the live game.

## Credits

Chain art, combat, resource and health symbols and action point backgrounds come from Talishar-FE’s src/img. Stack and combat history follow BuildGameState.php, GetPopupAPI.php, ActiveLayersZone, ChainLinks and ChainLinkSummary.

Card images © Legend Story Studios. See the [LSS asset terms](https://legacy.fabtcg.com/en/resources/terms-use-licensed-assets/) for restrictions on third-party applications, commercial entities and monetization. Permission is revocable.

The viewer uses [Talishar-FE](https://github.com/Talishar/Talishar-FE) grid and replay panel styles, playmat and audio. The parser follows the [Talishar](https://github.com/Talishar/Talishar) replay and game state formats. See [source references](README.md#隐私与来源) for upstream revisions.

Code is licensed under [GPL-3.0](LICENSE). The bundled fflate 0.8.2 library is [MIT licensed](fflate.LICENSE). Artwork and trademarks belong to their respective owners and are excluded from the code license. This project is not affiliated with Talishar or Legend Story Studios.
