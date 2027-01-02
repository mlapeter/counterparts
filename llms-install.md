# Installing Counterparts in Cline

Counterparts is long-term memory for an AI. This file tells an AI agent such as Cline how
to set up the local Counterparts MCP server. It is a stdio server. It needs no account and
no API keys.

## Requirements

- Node 22.15 or newer (check with `node --version`).
- `npx` on the PATH (it comes with Node).

If Node is older than 22.15, stop and tell the user. Do not upgrade Node without asking.
(Counterparts also runs on bun; the steps here use Node and `npx`.)

## Steps

1. Do not clone this repository and do not build anything. The server is published on npm
   as the package `counterparts`, and `npx` fetches it.
2. Add this entry to `cline_mcp_settings.json`, inside `mcpServers`, keeping every entry
   that is already there:

   ```json
   {
     "mcpServers": {
       "counterparts": {
         "command": "npx",
         "args": ["-y", "-p", "counterparts", "counterparts-mcp"],
         "disabled": false,
         "autoApprove": []
       }
     }
   }
   ```

3. Wait for the server to show as connected. The first start downloads the package and can
   take a minute.
4. Check it: call the `wake` tool. A new memory has little or nothing to report, and that
   is a pass.

## Using it

- Call `wake` at the start of a task to read what is recent and due.
- Call `remember` to save a memory when something mattered.
- Call `recall` to search earlier memories.
- Call `session_end` at the end of a task to hand back its memories.

The server has 11 tools: `chapter`, `dream`, `meet`, `recall`, `reflect`,
`remember`, `scope`, `self_page`, `session_end`, `status`, `wake`. Each describes itself.

## Good to know

- The memory is one SQLite database under `~/.counterparts` on this machine.
- There is also a hosted version at `https://app.counterparts.ai/mcp` (Streamable HTTP,
  OAuth sign-in). It is a separate memory. Use it only if the user asks for it.
- Help: https://counterparts.ai or support@counterparts.ai
