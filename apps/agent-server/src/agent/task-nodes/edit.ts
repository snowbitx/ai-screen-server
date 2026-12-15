// ai-screen-server/apps/agent-server/src/agent/task-nodes/edit.ts
/**
 * 一次最小的 Agentic RAG 闭环：
 * 用户提出图表需求
 *   → Agent 判断是否需要查询 ECharts 配置
 *   → 调用 search_echarts_options
 *   → query 转换成向量
 *   → SQLite 返回最相似的三条官方配置说明
 *   → Tool 把 path 和 description 交给 Agent
 *   → Agent 结合用户要求、当前节点和检索结果生成完整节点
 *   → toolStrategy 校验结构化结果
 *   → 从 result.structuredResponse 取得节点
 */
import { HumanMessage } from '@langchain/core/messages'
import { createAgent, toolStrategy } from 'langchain'
import { createChatModel, createNonStreamingModel } from '../../ai/model.js'
import { searchEChartsOptions } from '../../rag/search-echarts-options.js'
import {
  ADD_DATA_SOURCE,
  ADD_NODE,
  REMOVE_NODE,
  UPDATE_NODE,
  UPDATE_DATA_SOURCE,
} from '../action.js'

/**
 * 从已有数据源和本轮结果中找出当前节点任务依赖的数据源
 */
function getDataSourcesPrompt(state, prompt) {
  const taskDataSources = state.taskResults
    .filter(item => [ADD_DATA_SOURCE, UPDATE_DATA_SOURCE].includes(item.type))
    .map(item => item.node)

  const sourceList = state.dataSources?.length
    ? state.dataSources
    : state.page.dataSources || []
  const latestById = new Map()

  for (const item of [...sourceList, ...taskDataSources]) {
    if (item?.id) latestById.set(item.id, item)
  }

  const dataSources = [...latestById.values()].filter(item =>
    prompt.includes(item.id)
  )

  if (dataSources.length > 0) {
    return `
       数据源绑定规则：
       - 如果用户要求根据已有数据源创建图表，把提示词中给出的真实数据源 id 写入节点 dataId。
       - 前端会根据 dataId 找到数据源，并将数据源的 data 自动绑定到 ECharts 的 dataset.source。
       - 根据数据源的 dataDescription 使用真实字段设置 series.encode。
       - 不要把数据源的完整数据写入 props.option.dataset.source。
       - 柱状图的 series.type 为 bar，折线图的 series.type 为 line，面积图的 series.type 为 line 并设置 areaStyle；这三类图表必须生成 xAxis 和 yAxis，并将分类、名称或时间字段写入 encode.x，数值指标字段写入 encode.y。
       - 饼图的 series.type 为 pie，将分类或名称字段写入 encode.itemName，数值指标字段写入 encode.value，不需要生成 xAxis 和 yAxis。
       - 图表绑定对象数组数据源时，悬浮提示使用 tooltip.trigger 和 series.encode.tooltip 配置。
       - 正常应该生成 tooltip，让它自动映射，但是不要生成 tooltip.formatter。
       - 用户明确指定字段时以用户要求为准；否则根据 dataDescription 中的字段类型和业务含义推断。
       - 只能使用 dataDescription 中真实存在的字段，不能编造字段名。

       当前任务依赖以下数据源：
       ${JSON.stringify(dataSources, null, 2)}`
  }

  return ''
}

/**
 * 每次只执行当前下标对应的一项节点任务
 */
export async function handleEditTask(state) {
  const plan = state.editPlan[state.currentTaskIndex]
  const { type, id, action, prompt } = plan
  const schema = state.schema.material.find(item => item.type === type)
  const currentNode = state.page.nodes.find(node => node.id === id)
  let node

  if (action === ADD_NODE) {
    node = await generateNode(schema, prompt, state)
  }

  if (action === UPDATE_NODE) {
    if (!currentNode) throw new Error(`节点不存在：${id}`)
    node = await updateNode(currentNode, schema, prompt, state)
  }

  if (action === REMOVE_NODE) {
    if (!currentNode) throw new Error(`节点不存在：${id}`)
    node = currentNode
  }

  const currentAction = {
    type: action,
    node,
  }

  return {
    actions: [currentAction],
    taskResults: [...state.taskResults, currentAction],
    currentTaskIndex: state.currentTaskIndex + 1,
  }
}

/**
 * 根据物料 Schema 和提示词生成完整节点
 */
async function generateNode(materialSchema, prompt, state) {
  const agent = createAgent({
    model: createChatModel(),
    // 给 Agent 提供查询 ECharts 知识库的能力
    tools: [searchEChartsOptions],
    // 约束 Agent 最终返回符合当前物料 Schema 的结构化节点
    responseFormat: toolStrategy(materialSchema.configSchema),
    systemPrompt: `
      你是一个 AI 大屏设计器的节点生成助手。
      请根据用户要求生成一个完整的 ${materialSchema.name} 节点。
      必须遵守结构化输出 Schema。
      对于可选属性，如果用户没有明确要求，可以留空。
      如果是图表物料，使用的是 ECharts，props.option 必须使用 ECharts 的配置字段完成。

      ${getDataSourcesPrompt(state, prompt)}

      如果需要确认 ECharts 配置字段、嵌套路径或字段含义，
      可以调用 search_echarts_options 查询 ECharts 官方配置。
    `,
  })

  const result = await agent.invoke({
    messages: [new HumanMessage(prompt)],
  })

  const node = result.structuredResponse as Record<string, unknown>

  return {
    ...node,
    id: crypto.randomUUID(),
    type: materialSchema.type,
  }
}

/**
 * 根据当前节点、物料 Schema 和提示词生成修改后的节点
 */
async function updateNode(currentNode, materialSchema, prompt, state) {
  const agent = createAgent({
    model: createNonStreamingModel(),
    // 给 Agent 提供查询 ECharts 知识库的能力
    tools: [searchEChartsOptions],
    // 约束 Agent 最终返回符合当前物料 Schema 的结构化节点
    responseFormat: toolStrategy(materialSchema.configSchema),
    systemPrompt: `
      你是一个 AI 大屏设计器的节点修改助手。
      当前选中的节点是 ${materialSchema.name}，请根据用户的要求修改该节点。
      必须遵守结构化输出 Schema。
      对于可选属性，如果用户没有明确要求，可以留空。
      如果是图表物料，使用的是 ECharts，props.option 必须使用 ECharts 的配置字段完成。

      如果需要确认 ECharts 配置字段、嵌套路径或字段含义，
      可以调用 search_echarts_options 查询 ECharts 官方配置。

      ${getDataSourcesPrompt(state, prompt)}

      规则：
       - 只能修改当前节点的 props、layout、style、dataId 等属性。
       - 禁止修改节点的 id、type 等属性。
       - 用户未涉及的名称、数据、布局和配置保持不变，返回完整节点。

      当前节点的内容：

      ${JSON.stringify(currentNode, null, 2)}
    `,
  })

  const result = await agent.invoke({
    messages: [new HumanMessage(prompt)],
  })

  const node = result.structuredResponse as Record<string, unknown>

  return {
    ...node,
    id: currentNode.id,
    type: currentNode.type,
  }
}
