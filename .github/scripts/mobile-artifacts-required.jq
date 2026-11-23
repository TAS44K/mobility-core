(.scope.outputs.mobile_apps | fromjson) as $apps |
.scope.result == "success" and .guards.result == "success" and
(if $event == "merge_group" then
  $apps == ["commuter", "driver"] and .scope.outputs.mobile == "true" and
  .package.result == "success"
elif $event == "pull_request" then
  ($apps == [] and .scope.outputs.mobile == "false" and .package.result == "skipped") or
  (($apps == ["commuter"] or $apps == ["driver"] or $apps == ["commuter", "driver"]) and
    .scope.outputs.mobile == "true" and .package.result == "success")
else false end)
