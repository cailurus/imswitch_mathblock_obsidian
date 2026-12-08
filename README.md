# Auto IME Switch for Math Block in Obsidian

IMSwitch automatically selects your configured English input source inside math and your configured prose input source when you leave math.

![demo_gif](./ime_switch_demo.gif)

## Features

- Automatic detection of math formula areas (between $ symbols)
- Automatically switches to English input when entering formula areas
- Automatically selects the prose input source when leaving formula areas
- Command palette toggle that can be assigned a hotkey
- Optional caret colors for the two configured input sources
- English input in Obsidian Vim Normal mode
- Customizable input method switching commands

## Installation

1. Open Obsidian Settings
2. Go to **Community plugins** and enable community plugins
3. Click **Browse** and search for **IMSwitch in Math Block**
4. Click Install
5. Enable the plugin

## Configuration

With `macism`, configure these settings:

| Setting | Default |
| --- | --- |
| English input source | `com.apple.keylayout.ABC` |
| Input source outside math | `com.tencent.inputmethod.wetype.pinyin` |
| IME selector command | `/opt/homebrew/bin/macism` |

On macOS, select the keyboard you want to use outside math, then run `macism` with no arguments in Terminal. Copy its output into **Input source outside math**. For example, Apple’s **Pinyin – Simplified** may report `com.apple.inputmethod.SCIM.ITABC`. Tencent WeType Pinyin is a third-party example that may report `com.tencent.inputmethod.wetype.pinyin`. Use the ID printed on your Mac for whichever keyboard you selected. Repeat for your English keyboard if you use a layout other than ABC. If needed, run `command -v macism` to find the executable path for **IME selector command**.

Run **IMSwitch in Math Block: Toggle automatic input source switching** from the command palette to pause or resume switching. You can assign it a shortcut under **Settings → Hotkeys**. The setting persists across restarts.

For caret colors, enter a hex value such as `#3B82F6` for the English source and `#C2410C` for the prose source. While the focused editor is active and switching is enabled, the plugin queries the selector roughly once per second. It uses the theme color for other sources or blank settings. This requires a selector that prints the current source ID without arguments. `macism` supports this; if you pass extra arguments in your source settings, use the plain source ID to enable color matching.

With Obsidian's Vim keybindings active, the plugin selects English in Normal and Visual modes. Insert mode follows the math/prose setting. The Vim integration uses the editor adapter available in Obsidian 1.15.1. If the adapter is unavailable, the plugin continues to switch according to the cursor's location.

## System Requirements

- macOS: Requires [macism](https://github.com/laishulu/macism) to be installed
- Other systems: Requires appropriate command-line tools for switching input methods

## Important Notes

1. Default configuration is for macOS
2. For other operating systems, modify the commands in settings accordingly
3. Ensure input method switching tools are properly installed and configured

## Troubleshooting

If the plugin does not switch input sources, first try `macism <input-source-id>` in Terminal using the ID returned by `macism` for the keyboard you want. Check that the input menu changes, then run `macism` again to confirm the selected ID. If the command works, compare its path and the source IDs with the plugin settings.


## Contributing

Issues and Pull Requests are welcome to help improve this plugin.

Obsidian loads `main.js` directly. Run `node --check main.js` and `node --test` for local checks. To test in Obsidian, copy `main.js` and `manifest.json` into `.obsidian/plugins/imswitch-mathblock` in a test vault and enable the plugin.

## License

MIT License
