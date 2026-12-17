// 演练用的界面分支。设备未获授权时保留原会话。
export function onHandoff(authorized) {
  return authorized ? 'continue-on-new-device' : 'stay-on-current-device'
}
