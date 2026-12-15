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
import { generateDataSource, updateDataSource } from './dataSource.js'

/**
 * 按 editPlan 的顺序逐项执行，生成编辑动作
 */
export async function handleEditTask(state) {
  const plans = state.editPlan
  const actions = []

  for (const plan of plans) {
    const { type, id, action, prompt } = plan
    const schema = state.schema.material.find(m => m.type === type)

    if (action === ADD_NODE) {
      const node = await generateNode(schema, prompt)
      actions.push({
        node,
        type: ADD_NODE,
      })
    }

    // node 是通用 payload：节点动作放节点，数据源动作放数据源，所以不用特意改成dataSource
    if (action === ADD_DATA_SOURCE) {
      const dataSource = await generateDataSource(
        prompt,
        state.schema.dataSource
      )
      actions.push({
        type: ADD_DATA_SOURCE,
        node: dataSource,
      })
    }

    if (action === UPDATE_DATA_SOURCE) {
      const currentDataSource = state.page.dataSources.find(
        item => item.id === id
      )
      if (!currentDataSource) throw new Error(`数据源不存在：${id}`)

      const dataSource = await updateDataSource(
        prompt,
        currentDataSource,
        state.schema.dataSource
      )
      actions.push({
        type: UPDATE_DATA_SOURCE,
        node: dataSource,
      })
    }

    const currentNode = state.page.nodes.find(node => node.id === id)

    if (action === UPDATE_NODE) {
      const node = await updateNode(currentNode, schema, prompt)
      actions.push({
        node,
        type: UPDATE_NODE,
      })
    }

    if (action === REMOVE_NODE) {
      actions.push({
        node: currentNode,
        type: REMOVE_NODE,
      })
    }
  }

  return {
    actions,
  }
}

/**
 * 根据物料 Schema 和提示词生成完整节点
 */
async function generateNode(materialSchema, prompt) {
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
async function updateNode(currentNode, materialSchema, prompt) {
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

      规则：
       - 只能修改当前节点的 props、layout、style、dataId 等属性。
       - 禁止修改节点的 id、type 等属性。
       - 如果用户要求绑定数据源，把数据源的真实 id 写入 dataId。
       - 前端会根据 dataId 找到数据源，并将数据源的 data 自动绑定到 ECharts 的 dataset.source。
       - 图表绑定数据源时，根据数据描述中的真实字段修改 series.encode；不要把数据源的完整数据写入 props.option.dataset.source。
       - 柱状图的 series.type 为 bar，折线图的 series.type 为 line，面积图的 series.type 为 line 并设置 areaStyle；这三类图表必须包含 xAxis 和 yAxis，并使用 encode.x 和 encode.y。
       - 饼图的 series.type 为 pie，使用 encode.itemName 和 encode.value，不需要生成 xAxis 和 yAxis。
       - 图表绑定对象数组数据源时，悬浮提示使用 tooltip.trigger 和 series.encode.tooltip 配置。
       - 正常应该生成 tooltip，让它自动映射，但是不要生成 tooltip.formatter。
       - 用户明确指定字段时以用户要求为准；否则根据 dataDescription 中的字段类型和业务含义推断，且不能编造字段名。
       - 除了完成绑定必须修改的 dataId 和 series.encode，保留节点其他配置。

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
