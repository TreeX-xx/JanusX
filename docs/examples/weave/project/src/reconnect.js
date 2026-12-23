// 演练用的界面分支。授权结果由调用方提供。
export function onReconnect(authorized) {
  return authorized ? 'resume' : 'pair'
}
