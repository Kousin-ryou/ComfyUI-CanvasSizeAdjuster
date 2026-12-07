# Canvas Size Adjuster

在 ComfyUI 里拖一拖画幅，就能把宽高接给下游节点。做横版、竖版或方图时，可以先看着预览把比例调顺眼，再补上准确的像素数。

![Canvas Size Adjuster 节点。预览上方的 Width 和 Height 数值可以直接编辑。](docs/node.png)

## 怎么用

1. 拖画幅右下角调宽高。常用比例可以从 **Ratio Presets** 里选。点一次锁定比例，再点一次就能回到自由拖拽。
2. **Max side** 设基础画幅最长边的上限，有 `512`、`1024`、`2048` 三档。**Pixel Unit** 让宽高对齐到 `6`、`8`、`16`、`32` 或 `64` 的倍数。
3. 要整体放大或缩小，就调 **Multiplier**。已经知道最终尺寸时，直接改 `Width` 或 `Height` 右侧的数字。预览、数值框和输出会一起更新。

把 `Width` 和 `Height` 接到 **Empty Latent Image** 的对应输入，就能用这组尺寸开图。两个端口都输出整数，也可以接到其他接收宽高的节点。

![Width 和 Height 分别连接到 Empty Latent Image 的宽度和高度输入。](docs/connection.png)

## 安装

在 ComfyUI 的 `custom_nodes` 目录下执行。

```bash
git clone https://github.com/Kousin-ryou/ComfyUI-CanvasSizeAdjuster.git
```

也可以下载仓库 ZIP，把解压后的节点文件夹放进 `custom_nodes`。重启 ComfyUI，在节点菜单里搜索 **Canvas Size Adjuster**。
