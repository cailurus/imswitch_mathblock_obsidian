# Auto IME Switch for Math Block in Obsidian

IMSwitch automatically selects your configured English input source inside math and your configured prose input source when you leave math.

![demo_gif](./ime_switch_demo.gif)

## Features

- Automatic detection of math formula areas (between $ symbols)
- Dollar amounts such as `$20` stay in prose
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

On macOS, open the plugin settings first. Then select your usual prose keyboard from the system input menu and click **Use current input source** to save its ID to **Input source outside math**. **Check selector** runs the configured command and shows the ID it reports without saving it. Open settings before selecting the keyboard so the editor's automatic switching does not reset your choice.

You can still edit the source IDs or command arguments directly. Apple’s **Pinyin – Simplified** may report `com.apple.inputmethod.SCIM.ITABC`. Tencent WeType Pinyin may report `com.tencent.inputmethod.wetype.pinyin`. Use the ID reported on your Mac. If you use a layout other than ABC for English, select it while settings are open, click **Check selector**, and copy the ID into **English input source**. Run `command -v macism` in Terminal to find the executable if needed. A custom selector can use **Check selector** and **Use current input source** if it prints a single ID when run without a source argument.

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

If the plugin does not switch input sources, click **Check selector** in the plugin settings. Verify the executable path and quote it if it contains spaces. In Terminal, run `macism <input-source-id>` with the reported ID, check the system input menu, then run `macism` again to confirm the selection. You can keep using manual source arguments if your selector only supports switching.

## Upgrading

In **Settings → Community plugins**, check for updates and update **IMSwitch in Math Block**. For a manual update, replace `main.js` and `manifest.json` in `.obsidian/plugins/imswitch-mathblock` with the corresponding GitHub Release assets. Disable and re-enable the plugin to load the new files. Keep the existing `data.json` to preserve your settings.


## Contributing

Issues and Pull Requests are welcome to help improve this plugin.

Obsidian loads `main.js` directly. Run `node --check main.js` and `node --test` for local checks. To test in Obsidian, copy `main.js` and `manifest.json` into `.obsidian/plugins/imswitch-mathblock` in a test vault and enable the plugin.

### Releasing

1. Set the version in `manifest.json` and merge the release PR after its Node checks pass.
2. Tag the merged commit with the manifest version, such as `1.1.0`. Export `main.js` and `manifest.json` from that tag into an empty staging directory with `git archive <tag> main.js manifest.json | tar -x -C <directory>`.
3. Run `node scripts/check-release.cjs <tag> <directory>`, push the tag, and confirm that **Release check** passes in GitHub Actions.
4. Publish a GitHub Release for the existing tag with both staged files attached. Download the attachments into a separate directory and run the same checker on the download.

## License

MIT License
