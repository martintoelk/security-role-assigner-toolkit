# Modernized BU Security Role Assigner

A [Power Platform ToolBox](https://www.powerplatformtoolbox.com) tool to add or remove Dataverse
security roles on **teams** or **users** in bulk. It is made for **modernized business units**, where a team
or user can hold roles from any business unit, and also works with classic business units.

- **Left:** security roles with their business unit. **Right:** teams or users.
- Check rows on both sides, then **Add roles** or **Remove roles**.
- The environment is always shown at the top, and marked if it is a production environment.
- Before any change, a dialog names the environment, counts what will really change, warns about what is easy to
  miss, and lists every change (up to 500).
- A progress bar with **Stop after this change**, then the result per change (up to 500 per section): failed, not
  known, done. **Copy** puts it on the clipboard. Afterwards a line at
  the top says what happened, where and when. **Show result** opens it again until the next change or load.
- **Select all** checks the rows shown, **Clear** unchecks the whole list, also rows that are hidden. Search, click-to-sort columns,
  Shift+click to check a range, light and dark theme.
- **Inspect** opens the checked team or user in the
  [Modernized BU Security Role Inspector](https://github.com/martintoelk/user-team-role-inspector-toolkit), if installed.
- **Roles from the Role Inspector:** its button **Give the direct roles to others** checks the roles of a user or team here.
  You then check who gets them. If something is checked already, the tool asks before it replaces that. Nothing changes
  before you confirm, and roles from another environment are refused.

## What this tool changes

| Button | Change in Dataverse |
|---|---|
| Add roles to teams | Links roles to teams (`teamroles_association`) |
| Add roles to users | Links roles to users (`systemuserroles_association`) |
| Remove roles from teams / users | Removes those links |

Nothing else is written. It never creates, edits or deletes a role, team or user, and loading only reads.
There is **no undo button**. **Save current roles** in the confirmation writes the present roles of the checked
teams or users to a JSON file first.

## Business units

The mode is read from the environment and shown at the top.

- **Modernized:** the exact role you check is added, with its business unit.
- **Classic:** each role is shown once, and the copy in the target's own business unit is added. Removing
  takes away every copy of the role. The confirmation names the business unit of each copy.
- **Unknown:** the setting could not be read. Every copy is shown, and exactly the one you check is added. If
  Dataverse refuses it, the result names the copy from the target's own business unit, so you can check that one.

**Also remove copies from other business units** widens a removal to the copies of the checked roles that you did not
check. The confirmation counts and marks them. It is always on with classic business units.

## How it differs from similar tools

Security Roles Explorer also assigns roles to teams, using the copy from the team's own business unit. This tool
assigns the exact copy you pick, from any business unit, to many teams or users at once.

## Good to know

- **Ignore agent teams** is on by default. It hides teams whose description contains "power virtual agents".
- Access teams can't hold security roles, so they are not listed.
- Disabled users can get a role. The tool warns you before and after.
- Rows hidden by the search stay checked. A line below the buttons and the confirmation count them.
- If you switch the connection, the lists and checks are cleared. Nothing is written until you click
  **Load / Refresh** again.
- Your own privileges apply. If Dataverse refuses a change, its reason is in the result.

## Install

In ToolBox, open the marketplace, search for **Modernized BU Security Role Assigner** and install it. Connect it to an
environment and click **Load / Refresh**.

## Development

Node.js 22.12 or later.

```
npm install
npm test
npm run build
npm run validate
```

In ToolBox, turn on **Show Debug Menu** in Settings, then use **Debug > Load Local Tool** and pick this folder.

ToolBox 1.2.5 can fail to load a scoped package without a version. If that happens, add the version to the
package name.

## Credits

Based on the XrmToolBox plugin
[Modernized BU Security Role Assigner](https://github.com/martintoelk/Modernized-BU-Security-Role-Assigner)
by Martin Tölk (MIT).

## AI Assistance

A large part of this tool was written with AI assistants (OpenAI Codex and Claude Code).

## License

[MIT](https://github.com/martintoelk/security-role-assigner-toolkit/blob/master/LICENSE)
