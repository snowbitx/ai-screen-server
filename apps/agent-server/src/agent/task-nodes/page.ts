import { AIMessage, SystemMessage } from '@langchain/core/messages'
import { z } from 'zod'
import { createNonStreamingModel } from '../../ai/model.js'
import { ADD_DATA_SOURCE, ADD_NODE } from '../action.js'
import { PlanEditSchema, replaceDataSourceIds } from './planEdit.js'

export async function handlePageTask(state) {
  const materials = state.schema.material.map(({ type, name }) => ({
    type,
    name,
  }))

  const pagePlanSchema = z.object({
    editPlan: z.array(
      z.discriminatedUnion('action', [
        PlanEditSchema.extend({
          action: z.literal(ADD_NODE),
          id: z.null().describe('新增节点时为 null'),
          type: z.enum(materials.map(item => item.type)),
          dataId: z
            .string()
            .nullable()
            .describe('如果节点绑定数据源，则填写数据源的真实 id，否则为 null'),
        }),
        PlanEditSchema.extend({
          action: z.literal(ADD_DATA_SOURCE),
          id: z.string().describe('规划模型为新数据源生成的 UUID，注意不要和已有数据源重复'),
          type: z.null(),
        }),
      ])
    ),
    message: z
      .string()
      .nullable()
      .describe('信息不足时一次问清缺失内容，否则为 null'),
  })

  const model = createNonStreamingModel().withStructuredOutput(pagePlanSchema, {
    name: 'page_edit_plan',
    method: 'jsonSchema',
  })

  const result = await model.invoke([
    new SystemMessage(`
      你是大屏页面规划助手。把用户要求整理成按执行顺序排列的 editPlan，统一安排整页内容、布局和样式。
      每项只规划一个新增节点或数据源，具体配置由后续生成器结合当前 Schema 完成。

      规划规则：
      - 根据用户要求安排标题、指标和图表，只使用可用物料中的真实 type。
      - 新增节点的 action 为 add_node，type 为真实物料类型，id 和 eventName 为 null，title 简短说明任务。
      - 新增数据源的 action 为 add_data_source，必须为 id 生成合法 UUID，禁止使用已有数据源或者节点 ID，不能重复，type 和 eventName 为 null。
      - 如果生成的节点需要绑定数据源，必须把数据源的 id 写入节点的 dataId；如果不需要绑定数据源，dataId 为 null。
      - 每项节点 prompt 独立说明具体内容、表现形式、颜色、字号和用户的对齐要求，并明确 x、y、width、height。
      - 节点不越出画布、普通内容区域不重叠，留出标题、图例和坐标轴的空间；整页配色和字号层级统一。
      - 普通文本每个节点只有一套字号和颜色，因此每组指标的名称、数值拆成两个 text 任务。同一行名称样式统一，数值样式统一且更突出。
      - 字号以用户要求为准；未指定时，指标名称统一18px、数值统一36px，并分别写入对应任务。

      数据规则：
      - 新增数据源任务排在所有依赖节点之前；把数据源任务的 UUID 原样复制到关联节点的 prompt 中，共用一个源的节点复制同一个 UUID。
      - 用户提供数据或允许模拟数据时，按业务数据集规划 static 源；同一份数据供多张图使用时共用一个源，数据只保存在源中。
      - 数据源任务 prompt 完整传递源类型、名称、用户给定字段及含义、原始数据或模拟授权；保留用户原文和数值，不自行改写数据。
      - 图表任务 prompt 说明使用哪个数据源的真实 ID、类别或时间字段、指标及展示方式，不重复复制数据行；程序根据 prompt 中的源 ID 填写节点 dataId。
      - API 源必须有真实 URL，完整传递用户已给的请求要求；不编造业务数据、已有源 ID 或接口地址。

      其他规则：
      - 缺少业务内容、数据来源或必要接口地址时，返回空 editPlan，并通过 message 一次问清；可规划时 message 为 null。

      以下是当前编辑器的上下文数据：
      画布：${JSON.stringify(state.page.canvas, null, 2)}
      可用物料：${JSON.stringify(materials, null, 2)}
    `),
    ...state.messages,
  ])

  if (result.message) {
    return {
      messages: [new AIMessage(result.message)],
      editPlan: [],
      currentTaskIndex: 0,
      actions: [],
      taskResults: [],
    }
  }

  // 使用同一个 editPlan 和执行位置，整页生成不再创建第二套执行流程。
  return {
    editPlan: replaceDataSourceIds(result.editPlan),
    currentTaskIndex: 0,
    actions: [],
    taskResults: [],
  }
}
