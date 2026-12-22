<h1 align="center">Steam 游戏库与愿望单标签筛选</h1>

<p align="center">用社区标签，直接筛选 Steam 原生游戏库与愿望单。</p>

<p align="center">
  <a href="#安装与更新"><img src="https://img.shields.io/badge/version-1.3.0-blue?style=flat-square" alt="Version 1.3.0"></a>
  <a href="#兼容性验证范围与限制"><img src="https://img.shields.io/badge/status-stable-brightgreen?style=flat-square" alt="Stable"></a>
  <a href="https://github.com/datou1996/steam-tag-filter/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="MIT License"></a>
  <a href="#仓库文件"><img src="https://img.shields.io/badge/language-JavaScript-yellow?style=flat-square&amp;logo=javascript&amp;logoColor=black" alt="JavaScript"></a>
</p>

<p align="center">
  <a href="#安装与更新"><img src="https://img.shields.io/badge/userscript-Tampermonkey%20%7C%20Violentmonkey-orange?style=flat-square" alt="Userscript: Tampermonkey or Violentmonkey"></a>
  <a href="#兼容性验证范围与限制"><img src="https://img.shields.io/badge/tested-Chrome%20%2B%20Tampermonkey-brightgreen?style=flat-square&amp;logo=googlechrome&amp;logoColor=white" alt="Tested with Chrome and Tampermonkey"></a>
  <a href="#支持的页面与地址"><img src="https://img.shields.io/badge/Steam-games%20%7C%20wishlist-1b2838?style=flat-square&amp;logo=steam&amp;logoColor=white" alt="Supports Steam games and wishlist"></a>
  <a href="#steam选项原生筛选"><img src="https://img.shields.io/badge/Steam%20native%20filters-compatible-2a475e?style=flat-square&amp;logo=steam&amp;logoColor=white" alt="Compatible with Steam native filters"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/datou1996/steam-tag-filter/main/steam-tag-filter.user.js"><img src="https://raw.githubusercontent.com/datou1996/steam-tag-filter/main/install-button.svg" alt="一键安装 Steam 游戏库与愿望单标签筛选" width="420"></a>
</p>

<p align="center">
  <sub>先安装 Tampermonkey 或兼容的 Violentmonkey，再点击上方按钮一键安装。</sub><br>
  <sub>正式版 <code>v1.3.0</code> · 从 <code>main</code> 分支更新 · 仅修改当前页面视图，不修改 Steam 账号数据</sub><br>
  <sub>其他安装渠道：<a href="https://scriptcat.org/zh-CN/script-show-page/9793">ScriptCat</a> · <a href="https://greasyfork.org/zh-CN/scripts/612294-steam-%E6%B8%B8%E6%88%8F%E5%BA%93%E6%A0%87%E7%AD%BE%E7%AD%9B%E9%80%89">Greasy Fork</a> · <a href="#安装与更新">GitHub 镜像</a></sub><br>
  <sub><a href="https://github.com/datou1996/steam-tag-filter">GitHub 仓库</a> · <a href="https://github.com/datou1996/steam-tag-filter/issues">问题反馈</a></sub>
</p>

---

这是一个面向 Steam 社区游戏列表和商店愿望单的用户脚本。脚本读取当前页面已经加载的条目，通过 Steam 商店公开接口取得各游戏的社区标签，在页面内显示标签筛选面板，并将筛选结果应用到 Steam 原生列表。

## 功能概览

- 游戏库支持「所有游戏」「最近玩过」「已完成」「已关注」四个页签，各自按页面实际数据范围统计和筛选。
- 愿望单支持按标签搜索、多选标签以及「同时包含／任一匹配」两种匹配方式。
- 筛选直接作用于 Steam 原生列表：不匹配的卡片从当前视图移除，原生「个项目」计数、空结果布局和卡片同步更新，而不是只隐藏插件面板里的条目或左侧序号。
- 面板默认收起，只显示标题和数量；展开后才显示搜索框、匹配模式、标签和清空按钮。
- 游戏库面板位于原生页签栏下方；愿望单面板内联在标题、导出和统计按钮下方以及原生搜索、选项、排序工具栏上方，不固定在视口顶部。
- 支持 Steam 原生排序和原生「选项」筛选与标签筛选叠加。原生筛选包括平台、游戏类型、折扣、价格、排除项、Deck 兼容性和试用版等。
- 标签按游戏缓存在浏览器本地，之后再次访问可直接复用；缓存获取失败、接口限流和写入失败都有对应的状态提示或重试。
- 不修改 Steam 账号里的游戏库、愿望单、备注、分类或愿望单顺序，也不代替 Steam 登录。

## 支持的页面与地址

脚本由用户脚本管理器按站点和路径注入。只有下表列出的页面入口会自动显示筛选面板；域名、路径不匹配的页面不会运行。模板中的 `<自定义ID>`、`<17位SteamID64>` 都是占位符，实际使用时替换为对应值，不需要输入尖括号。

### 1. Steam 社区游戏列表

| 入口 | 支持的地址模板 | 说明 |
|---|---|---|
| 自定义资料页地址 | `https://steamcommunity.com/id/<自定义ID>/games/` | `<自定义ID>` 是个人资料的个性网址名称，不是显示昵称 |
| 数字 SteamID | `https://steamcommunity.com/profiles/<17位SteamID64>/games/` | `<17位SteamID64>` 为用户唯一的 64 位数字 SteamID |
| 当前登录账号的游戏库 | `https://steamcommunity.com/my/games/` | 由社区页面识别当前账号；脚本自身不读取或保存密码 |

脚本在 `steamcommunity.com` 上匹配 `/id/*/games*`、`/profiles/*/games*` 和 `/my/games*`。游戏列表页面需对当前浏览器可见；个人资料或游戏详情隐私受限、未登录导致跳转或没有可见数据时，面板不会显示。

游戏库页签通过网址查询参数指定：

| 页签 | 查询参数 | 说明 |
|---|---|---|
| 最近玩过 | `?tab=recent` | 默认页签，通常可省略 `tab` |
| 所有游戏 | `?tab=all` | 全部可见游戏 |
| 已完成 | `?tab=completed` 或 `?tab=perfect` | Steam 可能将地址规范化为 `perfect` |
| 已关注 | `?tab=followed` | 当前账号关注的游戏 |

每个游戏页签还支持 Steam 原生二级排序。示例中的 `?`／`&` 需按实际是否已有查询参数调整：

| 原生排序 | 查询参数 |
|---|---|
| 游戏时间 | `sort=playtime` |
| 名称 | `sort=name` |
| 成就完成情况 | `sort=achievements` |

在同一页面内切换页签或排序时会保留已选标签，并按新页签或排序后的原生数据重新计算数量。各账号可公开读取的游戏范围不同，面板数量以页面实际提供的数据为准。

### 2. Steam 商店愿望单

愿望单使用 `store.steampowered.com`，不是社区个人资料域名。支持以下两种新版商店愿望单入口：

| 入口 | 支持的地址模板 | 说明 |
|---|---|---|
| 自定义资料页的愿望单 | `https://store.steampowered.com/wishlist/id/<自定义ID>/` | 使用与公开个人资料相同的个性网址名称 |
| 数字 SteamID 的愿望单 | `https://store.steampowered.com/wishlist/profiles/<17位SteamID64>/` | 使用 17 位数字 SteamID，不是自定义名称 |

脚本在商店域匹配 `/wishlist/id/*` 和 `/wishlist/profiles/*`。对应脚本内的 `isWishlistMode` 只处理 `/wishlist/` 路径；它不会在商店首页、游戏详情页、购物车、社区中心的旧版愿望单页面或其他子路径注入。

愿望单是否可用取决于 Steam 页面本身能否向当前浏览器显示条目：

- 自己的愿望单可以使用当前已登录的浏览器打开，即使未对其他人公开。
- 其他用户的愿望单需要对脚本所在浏览器可见，例如设置为公开；私密或仅好友可见的内容通常无法显示。
- Steam 要求登录、地区限制导致页面不可用，或条目由 Steam 以其他方式阻止显示时，脚本不会绕过访问限制。
- 脚本只读取当前愿望单页面已经加载的数据，不调用修改愿望单的接口，也不会替你添加、删除、重排或导出愿望单。

愿望单的排序和「选项」原生筛选直接在 Steam 页面上操作即可，不需要手动拼网址。Steam 会自行把设置写入地址或内部状态，脚本跟随页面实际显示的当前视图。

### 3. 不支持的页面

以下范围不属于当前版本：

- 手机 App、Steam 客户端内置浏览器或没有桌面用户脚本管理器的浏览器环境。
- `steamcommunity.com/id/<自定义ID>/wishlist` 等社区旧版愿望单地址，以及不在上述 `@match` 路径中的页面。
- 私人档案、私密愿望单、仅好友可见内容，或 Steam 未向当前页面加载的数据。
- 除 Steam 社区游戏列表和商店愿望单之外的其他 Steam 页面。脚本不会把面板强行插入不认识的页面。
- 导出愿望单文件、批量修改库存、自动购买、跨账号同步或离线获取尚未缓存游戏的标签。

## 安装与更新

### 环境要求

1. 支持用户脚本的桌面浏览器，例如当前版本的 Chrome、Edge 或 Firefox。
2. 用户脚本管理器，例如 Tampermonkey；Violentmonkey 等兼容实现也可尝试。
3. 能访问 Steam 页面和 `api.steampowered.com` 的网络连接。首次读取大量标签需要联网，之后可复用本地缓存。

当前仓库主要在 **Chrome 开发者版的中文 Steam 页面和 Tampermonkey 实际安装环境**验证。其他浏览器、脚本管理器、操作系统、Steam 语言和地区未逐一实测，可能受自身用户脚本 API、跨域策略或 Steam 地区页面差异影响。

### 方式一：一键安装（推荐）

1. 先在浏览器中安装并启用 Tampermonkey 或兼容的用户脚本管理器。
2. 从下表选择一个安装渠道并打开安装地址。网络可直连 GitHub 时优先使用 GitHub 官方正式版；访问脚本平台或镜像时请核对页面上的脚本名称与版本。
3. 在用户脚本管理器的安装确认页核对名称、版本和命名空间（`local.steam-tag-filter`）后点击「安装」。已有旧版时通常显示为更新。
4. 刷新已打开的受支持页面。游戏库会在页签栏下方显示默认收起的筛选面板；愿望单会在标题及导出按钮下方显示默认收起的面板。

#### 官方与脚本平台

| 安装渠道 | 脚本页面 | 直接安装地址 | 说明 |
|---|---|---|---|
| **GitHub 正式版（推荐）** | [GitHub 仓库](https://github.com/datou1996/steam-tag-filter) | [安装 main 分支正式版](https://raw.githubusercontent.com/datou1996/steam-tag-filter/main/steam-tag-filter.user.js) | 仓库直接发布，脚本内的 `@downloadURL`／`@updateURL` 指向此地址 |
| **ScriptCat** | [ScriptCat 脚本主页](https://scriptcat.org/zh-CN/script-show-page/9793) | [从 ScriptCat 安装](https://scriptcat.org/scripts/code/9793/Steam%20%E6%B8%B8%E6%88%8F%E5%BA%93%E6%A0%87%E7%AD%BE%E7%AD%9B%E9%80%89.user.js) | 已收录正式版，可在 ScriptCat 页面查看介绍、版本及评论 |
| **Greasy Fork** | [Greasy Fork 脚本主页](https://greasyfork.org/zh-CN/scripts/612294-steam-%E6%B8%B8%E6%88%8F%E5%BA%93%E6%A0%87%E7%AD%BE%E7%AD%9B%E9%80%89) | [从 Greasy Fork 安装](https://update.greasyfork.org/scripts/612294/Steam%20%E6%B8%B8%E6%88%8F%E5%BA%93%E6%A0%87%E7%AD%BE%E7%AD%9B%E9%80%89.user.js) | 已收录正式版；平台会提供自己的更新地址并管理同步 |

ScriptCat 和 Greasy Fork 的页面版本、审核与同步时间由对应平台管理，可能比 GitHub 稍晚。从这些平台安装时，后续更新通常由平台的脚本管理器渠道或平台写入的更新地址处理；具体行为以安装后脚本管理器中显示的版本和更新来源为准。

#### GitHub 镜像与加速安装地址

直接访问 `raw.githubusercontent.com` 较慢时，可以使用以下镜像安装同一份正式版脚本。这些地址均已核对可返回版本 `1.3.0`，内容与 GitHub 官方脚本一致：

| 镜像服务／线路 | 安装地址 | 适用场景 |
|---|---|---|
| **jsDelivr（CDN）** | [cdn.jsdelivr.net 安装](https://cdn.jsdelivr.net/gh/datou1996/steam-tag-filter@main/steam-tag-filter.user.js) | 全球 CDN，建议作为首选镜像 |
| jsDelivr（Fastly） | [fastly.jsdelivr.net 安装](https://fastly.jsdelivr.net/gh/datou1996/steam-tag-filter@main/steam-tag-filter.user.js) | jsDelivr 备用线路 |
| jsDelivr（Gcore） | [gcore.jsdelivr.net 安装](https://gcore.jsdelivr.net/gh/datou1996/steam-tag-filter@main/steam-tag-filter.user.js) | jsDelivr 备用线路 |
| ghproxy.net | [ghproxy.net 安装](https://ghproxy.net/https://raw.githubusercontent.com/datou1996/steam-tag-filter/main/steam-tag-filter.user.js) | GitHub raw 社区加速代理 |
| gh-proxy.com | [gh-proxy.com 安装](https://gh-proxy.com/https://raw.githubusercontent.com/datou1996/steam-tag-filter/main/steam-tag-filter.user.js) | GitHub raw 社区加速代理 |
| gh-proxy.org | [gh-proxy.org 安装](https://gh-proxy.org/https://raw.githubusercontent.com/datou1996/steam-tag-filter/main/steam-tag-filter.user.js) | GitHub raw 社区加速代理 |

镜像使用说明：

- jsDelivr 是 CDN 服务，`ghproxy.net`、`gh-proxy.com`、`gh-proxy.org` 是第三方 GitHub 加速服务；它们不由本仓库维护，可能限速、维护、调整地址或受所在网络影响。某条线路不可用时换用其他线路或上方官方／脚本平台入口即可。
- 镜像和 CDN 可能缓存旧版本。安装确认页应显示脚本名「Steam 游戏库标签筛选」、版本 `1.3.0`、命名空间 `local.steam-tag-filter`；若显示旧版本，可刷新安装页或改用 GitHub 官方地址。
- 这些镜像返回的文件与 GitHub `main` 分支字节一致，脚本内的 `@updateURL` 仍然指向 `raw.githubusercontent.com`。镜像便于首次安装或手动覆盖更新，但若本机无法直连 GitHub，之后 Tampermonkey 自动检查 GitHub 更新也可能受阻；届时从镜像重新打开安装地址覆盖安装即可，不需要先卸载旧版。
- 不建议使用来源不明、要求输入 Steam 账号密码或要求关闭脚本管理器安全检查的第三方下载站。安装前可在脚本管理器确认安装内容；公开的用户脚本源码也可在本仓库直接审阅。

脚本头部声明：

- `@version`：当前正式版 `1.3.0`。
- `@downloadURL` 与 `@updateURL`：都指向 `main` 分支的脚本地址。
- `@grant GM_registerMenuCommand`：注册「清除标签缓存并重新加载」脚本菜单。
- `@grant unsafeWindow`：读取和更新页面自身的 Steam 列表数据。
- `@match`：仅包含上文列出的社区游戏列表和商店愿望单路径。

### 方式二：手动安装

打开脚本管理器的「添加新脚本」页面，将仓库中 [steam-tag-filter.user.js](steam-tag-filter.user.js) 的完整内容粘贴进去并保存，然后刷新目标页面。手动更新时用新版完整内容替换旧内容并保存，脚本身份由 `@name` 与 `@namespace` 识别。

### 自动更新

通过 GitHub 官方地址或上方字节一致的镜像安装后，脚本管理器会根据脚本内的 `@updateURL` 检查 `main` 分支。具体检查频率、是否自动安装更新由 Tampermonkey／Violentmonkey 的更新设置决定；未自动更新时，重新打开正式版安装地址或手动替换脚本即可。原始 GitHub raw 地址可能有短暂缓存，刚发布版本后若仍看到旧版本号，稍等片刻再刷新安装页。从 ScriptCat／Greasy Fork 安装的副本则由对应平台同步和更新，平台可能稍晚于 `main`。

## 使用方法

### 游戏库

1. 打开支持的社区游戏列表地址并刷新。
2. 面板默认收起，只保留标题和数量；标签仍会在后台分批加载，点击「展开」可查看加载进度和筛选控件。
3. 「同时包含」要求所选标签全部命中，「任一匹配」只需命中任意一个。切换模式会按当前已选标签重新计算。
4. 可在标签搜索框输入关键字缩小可见的标签按钮范围。
5. 点击「清空已选」恢复当前页签完整列表；点击「收起」只折叠面板，不取消已选标签。
6. 游戏库首次打开只读取当前页签需要的标签；不同页签的数据范围不同，切换后会按新页签重新统计标签数量和筛选结果。

### 愿望单

1. 打开支持的愿望单地址。Steam 商店可能要求等待页面自身完成加载；脚本随后读取当前愿望单视图中已经存在的条目。
2. 展开「按标签筛选愿望单」面板。标签在后台按游戏分批获取，较大的愿望单首次加载可能需要较长时间。
3. 选择标签即可筛选原生卡片。「同时包含／任一匹配」、标签搜索、收起、展开和清空的操作与游戏库相同。
4. 面板上的「显示 X / Y」中，**Y 是当前 Steam 原生筛选视图的条目总数，X 是其中同时命中已选标签的条目数**。例如只选一个标签时，Y 是该标签在当前原生视图中的命中数量；未选择标签时显示当前原生视图的完整数量。
5. 点击愿望单面板的「清空已选」只取消脚本标签，恢复到**当前 Steam 原生筛选**本身的完整结果，不一定等于整个愿望单；要回到全量愿望单，还需要在 Steam「选项」里取消其原生筛选。

愿望单筛选会更新 Steam 页面的内存数据视图。商店顶部导航显示的愿望单总数属于 Steam 自己的全局统计，不会因标签筛选而改变；应比较面板数量和原生列表的「个项目」文本。

### Steam「选项」原生筛选

点击愿望单工具栏的「选项」，可以使用 Steam 原生筛选。脚本跟随当前原生视图，并在其范围内叠加标签筛选；两类筛选可以同时使用。

| 原生选项类别 | Steam 页面提供的选择 | 脚本处理方式 |
|---|---|---|
| 视图 | 简洁、详细 | 切换卡片布局时保持标签筛选和原生基准；视图本身通常不改变条目集合 |
| 平台 | 任何操作系统、macOS、SteamOS + Linux | 只匹配对应平台的原生结果，可与标签叠加 |
| 种类 | 游戏、软件、DLC，可多选 | 按 Steam 原生类型结果筛选，取消后恢复对应基准 |
| 价格 | 任意价格上限或拖动价格滑条 | 跟随当前价格范围内的原生结果；具体货币和刻度由 Steam 页面决定 |
| 折扣 | 愿望单所有项目、所有打折项目、50% 或更高、75% 或更高 | 按当前原生折扣范围统计标签并叠加筛选 |
| 排除项 | 抢先体验、预发布、仅限 VR | 排除对应原生条目，可组合多个排除项 |
| Deck 兼容性 | 通过验证、可玩，可多选 | 跟随 Steam Deck 兼容性结果，并可叠加标签 |
| 相关项目 | 有试用版可用 | 只在该原生筛选结果内应用标签 |

使用要点：

- 只按标签筛选时，不选择其他标签也不会改变 Steam 原生筛选；取消原生筛选后会恢复更广的原生范围，并自动重新套用仍然选中的标签。
- 先选原生选项再选标签，或先选标签再改原生选项，两种顺序都受支持。
- 从一个原生筛选直接改选另一个（例如不同平台、不同折扣门槛或不同 Deck 状态）时，会切换到对应原生视图；切回之前用过的视图时，脚本会先恢复它的未套用标签基准，再重新叠加当前标签。
- 脚本为不同原生视图分别保存内存中的原始基准，只更新当前激活的原生视图缓存，不改写 Steam 服务器数据，也不把当前标签结果错误地保存成其他原生筛选的原始基准。
- 同时选中的原生条件越多，Y 通常越小；标签数量也只统计当前原生视图内已经取得标签的条目，不代表整个账号所有标签的总量。

### 愿望单原生排序、名称搜索与清空

- 选择标签后仍可使用 Steam 原生排序。对当前已筛选结果重新排序时，脚本保留标签筛选，不会把排序后的子集误当成新的全量愿望单基准。
- Steam 原生名称搜索会进一步收窄当前可见行；脚本面板的标签统计以当前原生视图为准。
- 在已选标签时点击「清空已选」会恢复完整的愿望单数量与卡片。完整列表里未参与上次排序的部分，可能需要刷新页面或重新选择一次原生排序后，才按新的排序方式展示；已选标签和脚本筛选结果本身不需要刷新才能清除。
- 面板位置和显示状态由脚本自身管理；原生排序、视图模式或选项重新渲染页面后，面板仍保持内联和可折叠。

## 标签数据、缓存与网络请求

### 标签来源

脚本只请求 Steam 商店公开标签接口，不抓取第三方标签站：

- `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/`：按游戏获取商店展示的标签 ID 等基础信息。
- `https://api.steampowered.com/IStoreService/GetLocalizedNameForTags/v1/`：按当前语言取得标签名称。

标签内容、排序和可用性由 Steam 返回的数据决定。不同语言可能显示不同名称；同一游戏在不同地区的商店标签也可能变化。页面标签与部分游戏详情页展示的社区标签集合可能随 Steam 数据处理方式有所不同。

### 首次加载

- 标签按批次请求，不会一次为整个库发送全部游戏。面板会在后台显示加载进度。
- 游戏库首次通常只需获取当前页签尚未缓存的游戏；愿望单需要获取当前原生视图中尚未缓存的游戏。
- 游戏数量越多、网络越慢，首次完成时间越长。已经取得的标签会保存在本地，后续访问和筛选不必重复请求全部数据。
- 接口限流、临时错误或标签尚未取回时，对应游戏暂时不会命中标签条件；完成加载后计数会更新。

### 本地缓存

- 缓存保存在当前站点的 `localStorage`，键名格式为 `steam-tag-filter:v<缓存版本>:<语言>`，例如使用简体中文时带有 `schinese`。脚本代码当前缓存版本为 `v1`，实现位于 `CACHE_VERSION`。
- 缓存按游戏 appid 保存标签 ID 集合和标签名称，不绑定某个 Steam 账号。同一浏览器中的不同账号访问游戏库时可复用这些公开标签。
- 游戏库（`steamcommunity.com`）与愿望单（`store.steampowered.com`）属于不同 Origin，各有独立 `localStorage`；愿望单和游戏库中的缓存互不共享。
- 不同语言使用不同缓存键，切换 Steam 页面语言后可能需要为该语言重新获取标签名称。
- 缓存只包含标签数据，不保存 Steam 密码、会话 Cookie 或愿望单完整副本。
- 若浏览器禁用本地存储、存储空间不足或配额受限，脚本会提示本次无法写入缓存；已经取回的标签在当前页面内存中仍可继续用于筛选，刷新后可能需要重新请求。

### 限流与重试

- 请求遇到 HTTP 429 或服务暂时不可用（如 429／503）时，脚本会暂缓后续请求并等待合理的重试间隔，成功后逐步恢复正常并发。
- 愿望单某个批次仍有缺失标签时，会在后台按递增间隔自动补取数轮，不需要手动刷新页面或清空缓存。
- 状态栏会显示加载、等待重试、部分标签暂未取回或本次不写入缓存等提示。只有长期失败、缓存损坏或需要强制刷新标签时才建议手动清除缓存。

## 数据与隐私

- 脚本只处理当前页面已经加载的条目数据，以及它能从上述公开商店接口取得的标签数据。
- 标签请求不携带 Steam 登录 Cookie，不上传个人游戏库、愿望单、账号标识或库存内容到第三方服务。网络目标为 Steam 自己的商店公开接口。
- 脚本不修改 Steam 账号资料、愿望单、游戏库、备注、分类或购买状态；清空标签、刷新页面、停用或卸载脚本都不会删除愿望单或库内游戏。
- 在愿望单中对标签结果的修改仅发生在当前页面内存中的 React Query 视图，并保留各原生视图的未套用标签基准用于恢复；不会向 Steam 提交修改愿望单的请求。
- 脚本不会绕过隐私设置。页面无法向当前浏览器显示内容时，脚本不会显示伪造的条目或请求私有数据。
- 文档、提交记录和示例只使用通用地址模板，不记录特定账号的个人游戏列表或私密标签。

## 常见问题与排查

### 页面没有出现筛选面板

1. 确认地址属于上文「支持的页面与地址」，并且访问的是桌面版社区游戏列表或商店愿望单，而不是个人资料首页、手机版、Steam 客户端或社区旧版愿望单。
2. 确认 Tampermonkey／Violentmonkey 中脚本已启用，版本为 `1.3.0` 或更新版本，然后刷新页面。
3. 检查是否因未登录、私密资料、仅好友可见或地区限制导致 Steam 自己也没有显示列表。
4. 打开浏览器开发者控制台的 Console，过滤 `[Steam 标签筛选]` 查看脚本警告。Steam 页面结构改版时，脚本可能报告未能定位列表，而不会把面板插入错误位置。

### 面板显示加载中、数量持续为 0 或只有部分标签

- 先展开面板查看加载进度。首次获取大量游戏的标签需要时间，期间保持页面打开和网络可用。
- 若提示接口限流，脚本会自动等待和重试；持续返回错误时可稍后刷新当前页，已成功取得的数据会从本地缓存复用。
- 若只有部分游戏没有标签计数，可能是对应接口尚未成功、Steam 本身未给这些条目返回标签，或它们暂未取得名称；无法保证每个条目都有社区标签。
- 清除缓存会删除当前站点的全部已取得标签，需要重新请求，通常只在缓存损坏、标签名称长期异常或明确需要重新获取时使用。

### 面板数量与顶部愿望单总数不同

- 商店顶部导航的愿望单总数是 Steam 的全量统计，不随脚本标签筛选和多数原生「选项」改变。
- 面板的 Y 是当前原生视图总数，X 是其中命中标签的数量；原生筛选生效时 Y 可以小于顶部总数。
- 原生列表下方的「个项目」应与当前筛选后的原生卡片数量一致；面板的 X 应与该原生计数一致。

### 修改或取消 Steam 原生「选项」后结果没有恢复

- 当前正式版为每个原生视图保存独立的未套用标签基准，并在切回时恢复。若仍遇到异常，先确认加载的是 `main` 分支正式版 `1.3.0` 或更新版本。
- 可先点击面板「清空已选」区分是标签筛选还是 Steam 原生筛选未刷新，再刷新页面重试；反复切换不同平台、折扣或 Deck 选项时尤其建议记录具体操作顺序。
- 反馈问题时请描述原生选项名称和操作顺序，不要公开不愿分享的个人愿望单内容或私密标签。

### 标签名称、数量与 Steam 页面看起来不一致

- 标签通过 Steam 商店接口取得，可能随地区、语言、时间或接口返回顺序变化；以脚本实际取得的数据和状态栏提示为准。
- 如果刚切换页面语言，脚本可能正在为新语言读取名称和缓存，稍等加载完成即可。

## 清理缓存与卸载

### 只清除脚本标签缓存

在 Tampermonkey／Violentmonkey 的脚本菜单中点击 **「清除标签缓存并重新加载」**。该命令会：

1. 停止当前脚本实例的请求并恢复它修改过的页面内存数据。
2. 删除当前站点 `localStorage` 中以 `steam-tag-filter:` 开头的键。
3. 刷新当前页面，让脚本从 Steam 重新读取列表和标签。

它只清理当前站点（游戏库或愿望单之一）的脚本缓存，不影响 Steam 账号内容，也不清理另一个 Origin 的缓存。也可以在浏览器的站点数据管理中手动删除对应 Origin 的本地存储后刷新。

### 停止脚本或卸载

- 在脚本管理器中停用或删除脚本，然后刷新页面。脚本停止后 Steam 页面会重新加载自己的原生数据，标签筛选面板消失，愿望单与游戏库保持原样。
- 当前页面实例也可以由脚本热重载或开发者在控制台调用 `window.__steamTagFilterCleanup()`：恢复原生视图、断开监听和请求、移除面板与页面桥接对象。普通用户直接通过脚本管理器停用或卸载即可。
- 如需同时清除持久化标签数据，再使用脚本菜单的「清除标签缓存并重新加载」或手动删除 `steam-tag-filter:` 开头的本地存储键。

## 兼容性、验证范围与限制

- 在 Chrome 开发者版的中文 Steam 页面验证了游戏库四个页签、默认页签、三种原生排序参数、跨页签筛选、多标签「同时包含／任一匹配」、搜索、收起展开、清空恢复及缓存复用。
- 在 Tampermonkey 实际安装环境验证了愿望单面板内联位置、默认收起、标签统计、首次点击即更新原生卡片与「个项目」计数、单标签与多标签筛选、清空恢复、清理还原和原生排序后保留筛选。
- 已验证的 Steam 原生「选项」包括：Linux／macOS 平台相互切换及取消，简洁／详细视图，游戏／软件／DLC 单选与多选，所有打折项目、折扣阈值及取消，价格滑条，排除抢先体验／预发布／仅限 VR，Deck 通过验证／可玩及多选，有试用版可用；测试覆盖与标签叠加、改选、取消、再次切回曾用原生视图及清空标签后恢复原生结果。
- 未在所有浏览器版本、Steam 语言、账号类型和数据规模上逐一实测。可用标签、原生选项和页面结构会随 Steam 更新变化；若 Steam 改变内部结构，脚本可能暂时只显示加载或定位失败提示，需要更新适配。
- 大规模愿望单首次获取标签耗时更长，受 Steam 接口响应速度和限流影响；已缓存标签的后续筛选在本地完成。
- 本仓库不包含个人游戏名、愿望单内容、私密标签或库存数字；示例只使用通用地址模板和筛选项名称。

## 仓库文件

| 文件 | 用途 |
|---|---|
| [steam-tag-filter.user.js](steam-tag-filter.user.js) | 正式版用户脚本，包含游戏库与愿望单筛选、页面桥接、缓存和恢复逻辑 |
| [install-button.svg](install-button.svg) | README 顶部的一键安装按钮 |
| [README.md](README.md) | 安装、支持范围、使用、隐私和排障说明 |
| [LICENSE](LICENSE) | MIT 许可证原文 |

## 作者与许可

脚本作者及版权归属见脚本头部元数据：Jerre Jiang；DeepSeek Harness AI Assistant 为共同贡献者。

本项目采用 [MIT License](LICENSE) 开源。你可以自由使用、复制、修改、合并、发布、分发、再许可及销售本软件，包括商业用途。唯一条件是保留原始版权声明和许可声明；软件按「现状」提供，不附带任何明示或暗示的担保。
