---
title: 北京联通沃方宽看 IPTV，除了 udpxy 还可以用 msd_lite
date: 2026-12-21 18:08:00
updated: 2026-12-21 18:36:29
tags:
  - 网络
  - IPTV
  - udpxy
  - msd_lite
  - OpenWrt
categories:
  - 折腾
description: 北京联通沃方宽实测，用 iStoreOS 和 msd_lite 在局域网里看电视，顺手排查了一次抓包有数据、播放器却报 503 的问题。
---

去年家里换了北京联通的沃方宽。[之前用的 M3U 播放列表](https://github.com/Sowevo/my_script/blob/b146022a488e220a7e8a5f6b160c0c9c4770b9d8/m3u/IPTV_Unicom.m3u)还留着，可换完宽带，软路由上的 IPTV 怎么也没配好。我一直以为沃方宽不支持 IPTV，就没再折腾。

这一放就是一年。

今天突然想起来，干脆在软路由上抓个包，看看联通的组播到底能不能收到。结果刚发出请求，二十几毫秒后，CCTV-1 的数据就来了。

<!--more-->

## 先试试能不能收到组播

家里是台 x86 软路由，跑的 iStoreOS 24.10.8。光猫出来一根网线接在 `eth0` 上，软路由拨号上网，拨完号还有个 `pppoe-wan`。

我从 [Beijing-IPTV](https://github.com/qwerttvv/Beijing-IPTV) 的北京联通组播列表里选了一个高清台和一个超高清台。

| 频道 | 组播地址 |
| --- | --- |
| CCTV-1 综合 | `rtp://239.3.1.129:8008` |
| 北京卫视 | `rtp://239.3.1.118:8001` |

在软路由上临时加入组播，顺便用 tcpdump 看看包从哪儿回来。拿 CCTV-1 举例，抓包命令如下。

```bash
tcpdump -ni eth0 'igmp or (udp and dst 239.3.1.129 and port 8008)'
```

注意，光开着 tcpdump 在那儿等可不行，得有程序去申请加入这个组。后面装好 msd_lite，拿播放器打开对应的地址，也能触发这个动作。

从发出 IGMP 请求到收到第一个视频包，前后也就二十几毫秒。又单独在 `eth0` 上试了一遍，两个台都有数据。

所以我家这条线，**上网走拨号出来的 pppoe-wan，收电视直接用下面那块物理网卡 eth0**。

北京联通的用户可以先拿上面这两个台试试。其他地区的组播地址和接入方式可能不一样，这篇就仅供参考了。

## 用 udpxy 或 msd_lite 把组播转成 HTTP

很多 OpenWrt 的 IPTV 教程用的都是 [udpxy](https://github.com/pcherenkov/udpxy)。我这次用了 [msd_lite](https://github.com/rozhuk-im/msd_lite)，Beijing-IPTV 的作者也推荐它。

这俩都能把组播转成 HTTP，区别在于多台设备一起看时，软路由怎么处理这些请求。

比如客厅的电视正在看北京卫视，我又在电脑上打开了同一个台。udpxy 每收到一个新的转发请求，就会启动一个独立进程。msd_lite 用的是[线程池](https://github.com/rozhuk-im/msd_lite/blob/master/src/stream_sys.c)，电脑可以直接接着用电视正在看的那路组播流，软路由收一份，再分别发给电视和电脑。

当然，家里就一两台设备看电视，估计也感受不到多大区别。这次只试了 msd_lite，没拿两者做并发测试。已经用上 udpxy 的话，接着用就行。

拿 CCTV-1 举个例子，假设 udpxy 监听在 4022，msd_lite 监听在 23234，播放器里的地址就差个端口。

```text
udpxy     http://10.0.0.1:4022/rtp/239.3.1.129:8008
msd_lite  http://10.0.0.1:23234/rtp/239.3.1.129:8008
```

这两个端口都可以自己定。两者转发时都不用转码，4K 能不能解得动就看播放设备了。

### 安装和配置 msd_lite

ImmortalWrt 提供了 msd_lite 的 [LuCI 管理界面](https://github.com/immortalwrt/luci/tree/openwrt-24.10/applications/luci-app-msd_lite) 和中文包。

我这台 iStoreOS 自带的源里没搜到，最后用的是 ImmortalWrt 24.10 的三个包，主程序选的 x86_64。

```text
msd_lite
luci-app-msd_lite
luci-i18n-msd_lite-zh-cn
```

装完在「服务」里就能看到 Multi Stream daemon Lite。我把默认的两个通配监听地址都删了，只留路由器的内网地址。接收接口直接在 UCI 里指定物理网卡，`network` 留空。最后的 `/etc/config/msd_lite` 长这样。

```text
config instance
    option enabled '1'
    list address '10.0.0.1:23234'
    option interface 'eth0'
    option precache_size '512'
```

监听端口用的是 Beijing-IPTV 示例里的 `23234`。

### 抓包有数据，打开却是 503

服务起来了，电脑上试一下。

```bash
curl -s --max-time 6 -o /dev/null -w '%{http_code} %{size_download}\\n' \
  http://10.0.0.1:23234/rtp/239.3.1.129:8008
```

等了几秒钟，回了个 `503 0`。一个字节的视频都没拿到。

这就有意思了。刚才抓到的包拿去解码，明明连画面都有了。趁着电脑再次请求这个频道，回软路由看了下。

```bash
cat /proc/net/igmp
netstat -uln | grep 8008
nft list chain inet fw4 input
```

组加进去了，UDP 端口也在监听。再看防火墙，平常上网的 `pppoe-wan` 有对应的规则，电视包进来的 `eth0` 却没匹配上，最后走到了拒绝规则。

**tcpdump 能在网卡上看到包，不代表这个包就能送到 msd_lite 手里。**

之前一直想着软路由要把电视转给电脑看，容易往 FORWARD 上想。其实这里有两段连接。组播包先交给路由器本机上的 msd_lite，这一步走 INPUT。电脑访问的 HTTP 服务则是另一段连接。

当时先临时放行了 CCTV-1 和北京卫视，再打开同一个地址，画面就出来了。

### 防火墙怎么放行

我这份北京联通的列表一共 135 个频道，组播地址全是 `239.3.1.x`。最开始我把每个台的 IP 和端口都写进了防火墙。后来一想，联通要是给某个台换个端口，我更新完 M3U 还得再改一次防火墙。

最后折中了一下，**只放行从 eth0 进来、目标地址在 239.3.1.0/24 里的 UDP 包，端口不限**。这样既不用放开整个组播地址段，也给上游加新频道留了点余地。

我这台软路由用的是 fw4。想临时试一下，可以在软路由上执行这条命令。

```bash
nft 'insert rule inet fw4 input iifname "eth0" ip daddr 239.3.1.0/24 meta l4proto udp counter accept'
```

- `insert rule inet fw4 input` 把规则插到 `input` 链最前面，让组播包在被拒绝之前先匹配这条规则。
- `iifname "eth0"` 指定接收组播的网卡，按自己抓包的结果填。
- `ip daddr 239.3.1.0/24` 匹配从 `239.3.1.0` 到 `239.3.1.255` 的目标地址。
- `meta l4proto udp` 只匹配 UDP，不限制端口。
- `counter accept` 统计匹配到的包数和字节数，然后放行。

播放时再跑一次 `nft list chain inet fw4 input`，就能看到这条规则里的 `packets` 和 `bytes` 一直在涨。

#### 重启后怎么让规则自动生效

前面用 `nft` 临时加的规则，重载防火墙或者重启软路由就没了。要让它开机自动生效，我改了两个文件。

先把下面这一行保存到 `/etc/msd_lite/iptv-input.nft`。这里只写规则本身，前面的 `nft insert rule inet fw4 input` 就不用写了。

```text
iifname "eth0" ip daddr 239.3.1.0/24 meta l4proto udp counter accept comment "msd_lite IPTV"
```

**单把文件放在这里，fw4 不会自动去读它。** 还得在 `/etc/config/firewall` 末尾加上这一段，原有的配置保留。

```text
config include 'msd_iptv'
    option type 'nftables'
    option path '/etc/msd_lite/iptv-input.nft'
    option position 'chain-pre'
    option chain 'input'
```

上面那行规则放在哪条链、放在什么位置，就由最后两项决定了。这样每次防火墙启动或重载时，fw4 都会把它加到 `input` 链的前面。

改完可以在软路由上先检查配置，检查通过再重载防火墙。

```bash
fw4 check && /etc/init.d/firewall reload
```

不用特意重启路由器，重载后查一下刚才加的规则就行。

```bash
nft list chain inet fw4 input | grep 'msd_lite IPTV'
```

能查到这行，说明规则已经加载了。再打开一个频道，隔几秒查一次，看看 `packets` 和 `bytes` 有没有往上涨。

以后只要新地址还是 `239.3.1.x`，更新一下 M3U 就行。万一哪天上游给新频道用了别的组播网段，列表更新了，新台却看不了，就得回来看看这条防火墙规则是不是也要改。目前这个范围应该够用了。

## 北京卫视还真是 4K

在电脑上从 HTTP 播放地址取了几秒钟的视频，用 ffprobe 看了下实际解出来的帧。

```bash
curl -s --max-time 6 http://10.0.0.1:23234/rtp/239.3.1.118:8001 |
  ffprobe -v error -f mpegts -select_streams v:0 -show_frames \
    -show_entries frame=width,height,color_transfer -of compact -i pipe:0 |
  head -n 1
```

```text
frame|width=3840|height=2160|color_transfer=arib-std-b67
```

最后那个 `arib-std-b67` 就是 HLG。两个台的结果放一块儿看更直观。

| 频道 | 分辨率 | 视频 | 音频 |
| --- | --- | --- | --- |
| CCTV-1 综合 | 1920 × 1080 | H.264 | MP2 |
| 北京卫视 | 3840 × 2160 | HEVC，HLG HDR | AC-3 |

这里只短测了这两个台。最早直接抓 4K 的包时，tcpdump 还报过丢包，长时间看稳不稳以后再说。

## 顺手把旧脚本也改了

两个台都能看了，这才轮到[之前那份 M3U](https://github.com/Sowevo/my_script/blob/b146022a488e220a7e8a5f6b160c0c9c4770b9d8/m3u/IPTV_Unicom.m3u)。旧列表里的地址是 `10.0.0.1:4022`，这次 msd_lite 用的是 `23234`。

新列表里的频道全部来自 [Beijing-IPTV](https://github.com/qwerttvv/Beijing-IPTV) 的[北京联通组播列表](https://github.com/qwerttvv/Beijing-IPTV/blob/master/IPTV-Unicom-Multicast.m3u)。我把原来的 [update.sh](https://github.com/Sowevo/my_script/blob/main/m3u/update.sh) 改了一下，让它下载这份 M3U，跳过被注释掉的频道，再把每个播放地址开头的 `rtp://` 换成 `http://10.0.0.1:23234/rtp/`。频道顺序和节目单地址都保留了。

以后要更新播放列表，在仓库根目录执行这条命令就行。

```bash
sh m3u/update.sh
```

这次生成的 [IPTV_Unicom.m3u](https://github.com/Sowevo/my_script/blob/main/m3u/IPTV_Unicom.m3u) 一共 135 个频道。

要用这份脚本的话，记得把里面的 `10.0.0.1:23234` 换成自家路由器的地址和监听端口。
