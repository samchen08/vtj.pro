# 用物料搭建列表并适配窄屏

接着[页面与路由练习](./pages-and-layout.md)，打开 `MemberList`。保留「查看张宁」按钮，在它下面搭建筛选栏和成员表格。先用静态数据验收结构、节点设置和宽度，再把查询行为接到 API。

## 1. 搭筛选栏并检查父子层级

1. 在**大纲树**选中根节点 `MemberList`，点**添加**，搜索并插入 `div` 物料「容器」。选中 `div`，把**属性 → 通用属性 → class** 设置为 `member-filter`。
2. 在大纲树指向 `div` 行，点击本行的**添加**，或选中容器后点节点工具条的 **+**。对话框的**目标组件**应显示 `div`。依次插入两个 `ElInput` 和一个 `ElButton`。
3. 选中两个输入框，分别将**组件属性 → placeholder** 填为「按姓名搜索」「按部门筛选」，两者的 **通用属性 → class** 都填 `member-filter-control`。选中筛选区的按钮，把**通用属性 → 文本**改成「查询」。每次填完点其他字段，画布和属性面板会同步。
4. 选中筛选区的按钮，试用节点工具栏的**向前移动**和**向后移动**，观察它在同级节点中的顺序。最后把「查询」放回两个输入框之后。大纲树也支持拖动，目标行中部用于改父节点，行间提示线用于改顺序。拖放未进入预期父级时，优先检查缩进和添加对话框的目标。

原生 `div` 可直接追加子节点。带插槽的物料会在「添加组件」对话框显示「组件插槽」。下一步插入表格后，可以选中 `ElTable` 试一次**添加 → 组件插槽 → #default**，搜索 `ElTableColumn`。如果只想保留练习的三列，选好后点击取消。

## 2. 给表格填三条记录

在大纲树选中 `MemberList` 根节点，插入 `ElTable`。「成员表格」与筛选容器同级。物料自带三列，打开表格的**属性 → 组件属性 → data**，点击值为 **Array** 的编辑区。把数组完整替换成下面的 JSON 并确定。

```json
[
  { "name": "张宁", "department": "研发", "email": "zhang@example.test" },
  { "name": "林遥", "department": "设计", "email": "lin@example.test" },
  { "name": "陈晓", "department": "运营", "email": "chen@example.test" }
]
```

展开大纲树中的 `ElTable`，依次选中三个 `ElTableColumn`。在**组件属性**修改 `label` 和 `prop`。

| 列     | label | prop         |
| ------ | ----- | ------------ |
| 第一列 | 姓名  | `name`       |
| 第二列 | 部门  | `department` |
| 第三列 | 邮箱  | `email`      |

```text
MemberList
├─ ElButton             查看张宁
├─ div                  member-filter
│  ├─ ElInput           按姓名搜索
│  ├─ ElInput           按部门筛选
│  └─ ElButton          查询
└─ ElTable
   ├─ ElTableColumn     姓名
   ├─ ElTableColumn     部门
   └─ ElTableColumn     邮箱
```

![大纲树显示查看详情按钮、嵌套在 div 下的筛选控件以及三列表格，画布可见三条记录](../assets/designer-workshop/member-outline.webp)

![添加组件对话框显示目标 ElTable、默认插槽及选中的 ElTableColumn 物料](../assets/designer-workshop/table-slot.webp)

表头出现但单元格为空时，先核对列的 `prop` 与数组字段拼写。表格误插进筛选容器时，先纠正大纲缩进，否则后面的 Flex 会作用到表格。

## 3. 用大纲树练习锁定与隐藏

在大纲树指向 `div` 行，点击**锁定**。筛选栏仍显示，但节点会标出锁定状态。点击同一行的**解锁**恢复编辑。接着点**隐藏**，筛选栏从画布消失，表格继续显示。点击原行的**显示**，让筛选栏回来，再进入下一步。

![大纲树中的 div 带锁定图标，旁边是解锁入口，画布仍显示筛选控件](../assets/designer-workshop/node-locked.webp)

![隐藏 div 后大纲仍保留该节点，画布保留查看详情按钮和三行表格](../assets/designer-workshop/node-hidden.webp)

布局突然少一组控件时，先看大纲树是否有隐藏图标。业务上根据条件控制显隐，可以在指令面板配置 `v-if` 或 `v-show`。

## 4. 调整间距并复现窄屏溢出

选中筛选容器 `div`，打开右侧**样式 → 间距**。点击盒模型 **padding** 区域的上边，选 `10` 并点**确定**。样式面板会显示上内边距 `10px`。这里修改的是当前节点的样式。

![样式面板盒模型里筛选容器的上内边距显示为 10px](../assets/designer-workshop/filter-spacing.webp)

再点顶部**页面设置 → CSS**。把下面的 scoped CSS 写入编辑器，点击该面板的保存图标。这段 CSS 同时作用于筛选容器和两个带指定 class 的输入框。先保留 `nowrap`，以便看到问题。

```css
.member-filter {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 12px;
  margin: 12px 0;
}

.member-filter-control {
  flex: 0 0 min(210px, 100%);
  min-width: 0;
}
```

![页面设置的 CSS 面板显示筛选栏的 Flex、间距和初始 nowrap 配置](../assets/designer-workshop/scoped-css.webp)

打开**预览**。先选顶部桌面图标，两个输入框与按钮应横排。再选铅笔图标进入**自定义尺寸**，依次把宽度和高度设为 `390` 和 `700`。每次输入后用 Tab 离开输入框。Web 母版在这个尺寸下仍占用左侧空间，筛选栏第一行只能看到部分控件。

## 5. 开启换行并验收两种尺寸

退出预览，再回到**页面设置 → CSS**，把 `flex-wrap: nowrap;` 改为 `flex-wrap: wrap;` 并保存。重新进入 `390 × 700` 预览，能看到两个输入框和查询按钮分行完整显示。切回桌面，控件仍在同一行。

| 390 × 700 · 换行前                                                                  | 390 × 700 · 换行后                                                                         |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| ![筛选栏不换行，只露出第一个输入框](../assets/designer-workshop/narrow-before.webp) | ![两个输入框和查询按钮分行显示，下面是表格](../assets/designer-workshop/narrow-after.webp) |

![在线桌面预览里两个输入框和查询按钮同排，表格展示姓名、部门和邮箱](../assets/designer-workshop/desktop-preview.webp)

窄屏图展示的是 Web 后台在有限宽度下的表现，母版导航和表格列也会占空间。表格的邮箱列仍需要横向查看。本次修改的验收点是筛选操作可以全部看到，且桌面仍保持横排。窄屏仍有控件越界时，回到画布确认两个输入框的 class 相同，且三件控件都在同一个 `div` 内。

下一章继续在同一个成员后台练习双向绑定、筛选和行事件。 [用状态、指令和事件做成员筛选](./state-and-events.md)
