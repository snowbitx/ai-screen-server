import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { z } from 'zod'
import type { ZodObject } from 'zod'
import { createNonStreamingModel } from '../../ai/model.js'
import { UPDATE_NODE } from '../action.js'

function stripEventCode(node) {
  return {
    ...node,
    events: node.events?.map(({ code, ...event }) => event),
  }
}

export async function handleEventTask(state) {
  const index = state.currentTaskIndex
  const task = state.editPlan[index]
  const material = state.schema.material.find(item => item.type === task.type)

  const nodes = state.page.nodes.map(item => {
    const node = state.taskResults.findLast(n => n.node.id === item.id)?.node
    return node || item
  })

  const currentNode = nodes.find(item => item.id === task.id)
  const nodeEvents = currentNode.events || []
  const currentEvent = task.eventName
    ? nodeEvents.find(item => item.name === task.eventName)
    : null

  const relatedNodes = nodes.filter(
    item => task.prompt.includes(item.id) && item.id !== currentNode.id
  )

  const eventOptions = material.eventOptions

  const eventSchema = z.fromJSONSchema(
    material.configSchema.properties.events.items
  ) as ZodObject

  // 模型只生成一条事件配置，code 是可执行的 JavaScript 函数体。
  const model = createNonStreamingModel().withStructuredOutput(
    eventSchema.extend({
      type: currentEvent
        ? z.literal(currentEvent.type)
        : z.enum(eventOptions.map(item => item.value)),
      name: currentEvent
        ? z.literal(currentEvent.name)
        : z.string().describe(`
      事件名称，确保唯一，不能和已有事件名称重复，已有事件名称如下：
      ${nodeEvents.map(item => item.name).join(', ')}
      `),
    }),
    {
      name: 'material_event',
      method: 'jsonSchema',
    }
  )

  const event = await model.invoke([
    new SystemMessage(`
      给当前已有节点新增或修改一条事件配置。
      生成规则：
      - code 只写 JavaScript 函数体，不要写 TypeScript 标注或 Markdown。
      - 只处理当前任务指定的事件；事件 code 只执行要求的交互，不附带其他操作。
      - 修改当前节点或其他节点的属性时，只使用 $context 中已声明的方法，不直接给节点对象赋值，不使用 this，也不猜测不存在的方法。
      - 修改其他节点时，只使用真实 id，不编造节点 id。
      - 只有当前事件的 payload 描述明确包含某个字段时，才读取 $payload 的该字段，不猜测参数结构。
      - 修改已有事件时，需要在当前事件 code 基础上进行修改，修改的时候如果用户没有明确要求，不要移除之前的代码，需要再保留当前 code 的基础之上进行修改。

      可使用参数：
      - $context：页面运行时上下文，用于读取和修改节点；方法及参数格式见下方的事件运行时类型。
      - $node：当前触发事件的节点，可读取其 id、props 等字段。
      - $payload：当前事件传入的数据，具体字段以物料事件选项的 payload 描述为准。

      参考信息：
      事件运行时类型：${state.schema.contextTypes}
      当前物料支持的事件：${JSON.stringify(eventOptions)}
      当前节点：${JSON.stringify(stripEventCode(currentNode))}
      待修改的事件（新增时为 null）：${JSON.stringify(currentEvent ?? null)}
      事件涉及的其他节点：${JSON.stringify(relatedNodes.map(stripEventCode))}
    `),
    new HumanMessage(task.prompt),
  ])

  const nextEvents = currentEvent
    ? nodeEvents.map(item =>
        item.name === currentEvent.name ? { ...item, ...event } : item
      )
    : [...nodeEvents, event]

  const action = {
    type: UPDATE_NODE,
    node: {
      ...currentNode,
      events: nextEvents,
    },
  }

  return {
    taskResults: [...state.taskResults, action],
    actions: [action],
    currentTaskIndex: index + 1,
  }
}
