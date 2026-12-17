---
id: desktop-release
role: module
state: confirmed
inputs:
  - scripts/verify-engine-packages.mjs
---
# 构建、验证与发布

维护桌面端和共享依赖的构建顺序、平台资源、安装及便携产物、更新和发布前检查。

## 从源码到安装包
<!-- weave: architecture id=structure -->

从锁文件与固定归档构建共享包，验证依赖内容，再打包平台资源。桌面安装包与签名插件分别发布和更新。打包后在干净配置验证入口、运行时依赖和旧配置恢复。
