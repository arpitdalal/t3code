# Kiro

Run the [Kiro CLI](https://kiro.dev/docs/cli/) (V3 engine) in T3 Code with your Kiro account, custom agents, steering, hooks, and MCP config.

## Set up Kiro

1. Install the Kiro CLI on the server machine:
   - macOS / Linux: `curl -fsSL https://cli.kiro.dev/install | bash`
   - Windows 11 (PowerShell): `irm 'https://cli.kiro.dev/install.ps1' | iex`
2. Run `kiro-cli login` (or choose **Use API key** in Kiro's settings on Kiro Pro+).
3. Open **Settings → Providers**, enable **Kiro**, and refresh. Set **Command** if `kiro-cli` (typically `~/.local/bin`) isn't on `PATH`.

## MCP servers

Kiro loads MCP servers from its own configuration on the server machine. OAuth MCP servers need a
separate sign-in in T3 Code, even if they already work in the Kiro terminal.

In **Settings → Providers → Kiro**, select the server's MCP sign-in method, choose **Connect MCP
server**, and open the sign-in page. Servers discovered in a project include its path in the method
name. T3 Code saves Kiro's MCP credentials for that provider instance, so new threads and server
restarts reuse them.

When connecting remotely, the browser may finish on an unreachable localhost URL. Paste that final
URL into the sign-in screen's **Final localhost URL** field to complete the connection on the server.

Connecting or forgetting MCP sign-ins stops running Kiro threads; their history is kept.
Settings > Providers > Kiro lists each MCP server's connection status. **Authentication required**
means Kiro needs a new sign-in; **Connection failed** means the connection failed for another reason.
Statuses update from Kiro sessions. Start a Kiro thread to check servers marked **Not checked**.
**Last check** shows the last result after its session closed, not a live connection.

**Forget MCP sign-ins** clears the instance's saved MCP credentials. Your Kiro account stays signed
in, and this does not revoke access at the external service.

## Models and custom agents

- **Models**: Listed from your signed-in Kiro account (defaults to `auto` unless your account/org sets another). Supported models expose a **Reasoning** effort selector.
- **Custom agents**: Pick built-in agents (e.g. Spec, Plan) or user agents from `~/.kiro/agents` in the **Agent** selector next to the model (refresh provider after adding/removing agents). Project `.kiro/agents` are not listed yet. The thread's model takes precedence over an agent's `model` field.

Skills in `~/.kiro/skills` and the project's `.kiro/skills` appear in the skill picker.
Project skills override user skills with the same name.

The context meter shows Kiro's reported usage.

## Permission modes

- **Supervised**: Prompts for writes and commands, disables Kiro Autopilot, and asks you to review file changes at the end of a turn.
- **Full access**: Approves tool calls automatically with Autopilot on.

**Auto** and **Auto-accept edits** are not supported. Kiro's **Always allow** (which persists workspace-wide) is only shown when Kiro offers no one-time option.

## Steering, forks, and compaction

- **Steering**: Text follow-ups join the running turn after the current step; messages with images restart the turn.
- **Forking**: Uses Kiro's native conversation copy up to the selected message.
- **Compaction**: Supports `/compact` as well as Kiro's automatic compaction.

Select Kiro under **Settings → Threads → Text generation model** to generate titles, commit
messages, PR descriptions, and branch names with Kiro.
