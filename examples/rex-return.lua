-- Copy into Rex init.lua after replacing IDs with those of your Radar pane.
-- Run `rex block ls --all --json --short=false` to locate the full IDs.
local radar_session = "session:REPLACE_ME"
local radar_block = "block:REPLACE_ME"
rex.action {
  name = "return_to_radar",
  title = "Return to Pi Radar",
  run = function(ctx, args)
    local result, err = rex.session.focus_block {
      session_id = radar_session,
      block_id = radar_block,
    }
    if not result then error(err or "Radar pane not found") end
    return result
  end,
}
rex.bind("ctrl+cmd+r", "return_to_radar")
-- Server-side focus is documented; client switching across sessions must be tested.
