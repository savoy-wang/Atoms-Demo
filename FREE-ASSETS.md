# 免费图片和字体策略

本项目不购买或接入收费图库、付费字体服务。仅使用下面白名单的免费许可素材；模型API的用量与素材费用分开。

## 图片

Pexels License：https://www.pexels.com/license/

有限目录为咖啡拉花、咖啡馆、餐厅、森林和工作室。每项保留Pexels原图页；作者姓名未独立核实时使用来源页指引，不编造作者。下载在服务端进行，压缩后嵌入项目，不依赖网页热链。Pexels允许免费用于个人和商业项目，但不允许原样作为独立照片或图库转售，也不能暗示被摄主体背书等；具体以条款为准。

## 字体

DM Sans与Noto Serif SC：SIL Open Font License 1.1。通过Fontsource CDN取得字体文件，同时核对Google Fonts官方仓库的许可文本。保留原许可及版权声明，随工程导出，不单独售卖字体。

- https://github.com/google/fonts/tree/main/ofl/dmsans
- https://github.com/google/fonts/tree/main/ofl/notoserifsc

中文字体使用所需字形所属的分片，可能因字集大而超过演示环境的大小限制。此时明确报错，不能虚报安装成功；可缩小标题字集或使用系统字体回退。

## 追溯与导出

每个生成工程的 src/assets/manifest.json 保存素材ID、源页面、许可URL、作者来源指引、下载时间和SHA-256。ASSET-LICENSES.md汇总使用条件，licenses/*-OFL.txt保存完整字体许可。完整ZIP包含这些文件。

2026-12-04核对来源：Pexels官方License、Google Fonts官方OFL文本。此清单记录所用素材的已知许可，不把“免费”扩大解释为任何用途均无条件允许。
