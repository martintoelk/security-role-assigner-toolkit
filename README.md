# Modernized BU Security Role Assigner

A [Power Platform ToolBox](https://www.powerplatformtoolbox.com) tool to add or remove Dataverse
security roles on **teams** or **users** in bulk. It is made for **modernized business units**, where a team
or user can hold roles from any business unit, and also works with classic business units.

- **Pick a role on the left, then tick the teams and users on the right** that should have it. Untick to take it away.
  The arrow at the end of a row turns it around: one team or user on the right, and all its roles to tick on the left.
- One sentence at the top always says what will happen, and how many people get or lose something.
- Nothing is written before **Review changes**. It reads what everybody holds at that moment, then shows every change per
  team and user, what stays, and the environment. Changes that somebody else has made meanwhile are never undone.
- Ctrl or Shift picks several at once. **Same roles as…** gives a team or user the roles of another one.
- The environment is always shown at the top, with a red band and a red button if it is a production environment.
- A progress bar with the current change and **Stop after this change**. If all went well, one line says so. Otherwise the
  result opens: failed, not known, done (up to 500 per section). **Copy** puts it on the clipboard. What failed or was not
  attempted stays as a change to review.
- Search, filter by business unit and solution, click-to-sort columns in every list, light and dark theme. Everything works with the keyboard:
  Ctrl+K finds any role, team or user, F6 moves between the lists, Space ticks, Ctrl+Enter reviews.
- **Inspect** opens the picked team or user in the
  [Modernized BU Security Role Inspector](https://github.com/martintoelk/user-team-role-inspector-toolkit), if installed.
- **Roles from the Role Inspector:** its button **Give the direct roles to others** picks the roles of a user or team here.
  You then tick who gets them. Changes that you have not applied yet stay. Roles from another environment are refused.

## What this tool changes

| Change | In Dataverse |
|---|---|
| A tick for a team | Links the role to the team (`teamroles_association`) |
| A tick for a user | Links the role to the user (`systemuserroles_association`) |
| A tick taken away | Removes that link |

Nothing else is written. It never creates, edits or deletes a role, team or user, and loading only reads.
There is **no undo button**. **Save current roles** in the review writes the present roles of the changed
teams and users to a JSON file first.

## Business units

The mode is read from the environment and shown at the top.

- **Modernized:** every business unit's copy of a role is a row of its own, with the business unit beside the name. A tick
  gives exactly that copy. The teams and users of the same business unit are listed first.
- **Classic:** a role always comes from the own business unit, so each role is one row. Taking a role away removes every
  copy of it.
- **Unknown:** the setting could not be read. You see every copy, and the review says that Dataverse may refuse one from
  another business unit than the own.

**Same roles as…** gives the copy of the own business unit for each role that the other one has from its own. Roles from a
third business unit stay as they are.

Both lists can be filtered by business unit, and the roles also by solution. A solution holds a role once, so all copies of
it are listed. If the solutions can't be read, that filter is left out and the tool says so.

## How it differs from similar tools

Security Roles Explorer also assigns roles to teams, using the copy from the team's own business unit. This tool
gives a role from any business unit that you pick, to many teams and users at once.

## Good to know

- **Ignore agent teams** is on by default. It hides teams whose description contains "power virtual agents".
- Access teams can't hold security roles, so they are not listed.
- Disabled users can get a role. The tool warns you before and after.
- Loading reads all role assignments and team memberships. If the memberships can't be read, the head counts are left out.
- If you switch the connection, the lists and changes are cleared. Nothing is written until you click
  **Load / Refresh** again. A refresh of the same environment keeps your changes.
- Your own privileges apply: to read teams, users and roles, and to assign roles. If Dataverse refuses a change, its reason is
  in the result.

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
