#!/usr/bin/env lua
-- Python owns catalog loading, selection, verification and file operations.
local function quote(value)
  return "'" .. value:gsub("'", "'\\''") .. "'"
end

local path = arg[0]:match("^(.*[/])") or "./"
local command = {"python3", "-B", quote(path .. "deploy.py")}
if not arg[1] or arg[1] == "deploy" then
  if arg[1] then table.remove(arg, 1) end
  table.insert(command, "tui --picker line")
end
for _, value in ipairs(arg) do table.insert(command, quote(value)) end
local ok, _, code = os.execute(table.concat(command, " "))
os.exit(ok and 0 or code or 1)
