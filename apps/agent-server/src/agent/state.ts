import { MessagesValue, StateSchema } from '@langchain/langgraph'
import { z } from 'zod'
import { ClassificationSchema } from './classification.js'
import { PlanEditSchema } from './task-nodes/planEdit.js'
import { ActionSchemaType } from './action.js'

const Action = z
  .object({
    type: ActionSchemaType,
    node: z.record(z.string(), z.json()),
  })
  .describe('前端要执行的动作')

// z.record(z.string(), z.json()) 表示是对象 第一个参数是 key需要是字符串，第二个参数是对象的值-可以转json的数据（非map和set）
export const State = new StateSchema({
  // MessagesValue 节点状态会与之前的节点返回值合并
  messages: MessagesValue,
  // 页面数据
  page: z.record(z.string(), z.json()),
  // 选中的节点
  selectedNodeIds: z.array(z.string()),
  // 数据源摘要，供规划模型理解已有数据源
  dataSources: z.array(z.record(z.string(), z.json())).default([]),
  // 物料、画布和数据源的 Schema 定义，供 AI 理解
  schema: z.object({
    version: z.number().optional(),
    material: z.array(z.record(z.string(), z.json())),
    canvas: z.record(z.string(), z.json()),
    dataSource: z.record(z.string(), z.json()),
    // 前端导入的 context-types.ts 原文，供模型理解事件运行时的类型
    contextTypes: z.string(),
  }),
  // 用户意图
  classification: ClassificationSchema,
  // 编辑计划
  editPlan: z.array(PlanEditSchema).default([]),
  // 编辑动作
  actions: z.array(Action).default([]),
  // 本轮已经完成的任务结果
  taskResults: z.array(Action).default([]),
  // 当前执行到第几项
  currentTaskIndex: z.number().default(0),
})
