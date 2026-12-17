import { z } from 'zod'

export const ADD_NODE = 'add_node'
export const UPDATE_NODE = 'update_node'
export const REMOVE_NODE = 'remove_node'
export const SET_EVENT = 'set_event'
export const ADD_DATA_SOURCE = 'add_data_source'
export const UPDATE_DATA_SOURCE = 'update_data_source'

export const ActionSchemaType = z
  .enum([
    ADD_NODE,
    UPDATE_NODE,
    REMOVE_NODE,
    ADD_DATA_SOURCE,
    UPDATE_DATA_SOURCE,
    SET_EVENT,
  ])
  .describe(
    `
    用户意图的操作类型：
    - ${ADD_NODE} = 新增一个节点
    - ${UPDATE_NODE} = 更新一个节点
    - ${REMOVE_NODE} = 删除一个节点
    - ${SET_EVENT} = 设置一个节点的事件
    - ${ADD_DATA_SOURCE} = 新增一个数据源
    - ${UPDATE_DATA_SOURCE} = 更新一个数据源
    `
  )
