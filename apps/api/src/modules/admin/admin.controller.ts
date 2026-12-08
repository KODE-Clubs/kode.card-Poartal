/**
 * ADMIN CONTROLLER — HTTP in, service call, standard success response out.
 * `req.user` is always an Admin here: the router checks that before any handler runs.
 */
import type { Request, Response } from 'express';
import { sendCreated, sendOk } from '../../common/responses/success-response.js';
import { adminService } from './admin.service.js';
import {
  activityQuerySchema, createDepartmentSchema, createJobTitleSchema, createUserSchema, idParamSchema,
  jobTitlesQuerySchema, levelColorRulesSchema, settingsSchema, updateDepartmentSchema,
  updateJobTitleSchema, updateUserSchema,
} from './admin.validation.js';

const actor = (req: Request) => req.user!.id;

export const adminController = {
  async getSettings(_req: Request, res: Response) {
    sendOk(res, { settings: await adminService.getSettings() });
  },
  async updateSettings(req: Request, res: Response) {
    const settings = settingsSchema.parse(req.body);
    sendOk(res, { settings: await adminService.updateSettings(actor(req), settings) }, 'Portal settings saved.');
  },

  async levelColors(_req: Request, res: Response) {
    sendOk(res, await adminService.levelColors());
  },
  async updateLevelColors(req: Request, res: Response) {
    const { rules } = levelColorRulesSchema.parse(req.body);
    sendOk(res, { rules: await adminService.updateLevelColors(actor(req), rules) }, 'Card colours saved.');
  },

  async listUsers(_req: Request, res: Response) {
    sendOk(res, { items: await adminService.listUsers() });
  },
  async createUser(req: Request, res: Response) {
    const input = createUserSchema.parse(req.body);
    const { user, initialPassword } = await adminService.createUser(actor(req), input);
    // initialPassword is set only when the account got the portal's default password.
    sendCreated(res, { item: user, initialPassword }, `Account created for ${user.name}.`);
  },
  async updateUser(req: Request, res: Response) {
    const input = updateUserSchema.parse(req.body);
    const id = idParamSchema.parse(req.params.id);
    const item = await adminService.updateUser(actor(req), id, input);
    sendOk(res, { item }, `Account for ${item.name} saved.`);
  },

  async listJobTitles(req: Request, res: Response) {
    const { departmentId } = jobTitlesQuerySchema.parse(req.query);
    sendOk(res, { items: await adminService.listJobTitles(departmentId) });
  },
  async createJobTitle(req: Request, res: Response) {
    const input = createJobTitleSchema.parse(req.body);
    const item = await adminService.createJobTitle(actor(req), input);
    sendCreated(res, { item }, `Job title "${item.name}" added.`);
  },
  async updateJobTitle(req: Request, res: Response) {
    const input = updateJobTitleSchema.parse(req.body);
    const id = idParamSchema.parse(req.params.id);
    sendOk(res, { item: await adminService.updateJobTitle(actor(req), id, input) }, 'Job title saved.');
  },

  async listDepartments(_req: Request, res: Response) {
    sendOk(res, { items: await adminService.listDepartments() });
  },
  async createDepartment(req: Request, res: Response) {
    const { name } = createDepartmentSchema.parse(req.body);
    const item = await adminService.createDepartment(actor(req), name);
    sendCreated(res, { item }, `Department "${item.name}" added.`);
  },
  async updateDepartment(req: Request, res: Response) {
    const input = updateDepartmentSchema.parse(req.body);
    const id = idParamSchema.parse(req.params.id);
    sendOk(res, { item: await adminService.updateDepartment(actor(req), id, input) }, 'Department saved.');
  },

  async dashboard(_req: Request, res: Response) {
    sendOk(res, await adminService.dashboard());
  },
  async retryNotification(req: Request, res: Response) {
    const id = idParamSchema.parse(req.params.id);
    sendOk(res, { item: await adminService.retryNotification(actor(req), id) }, 'Email queued to be sent again.');
  },
  async retryAllFailed(req: Request, res: Response) {
    const retried = await adminService.retryAllFailed(actor(req));
    sendOk(res, { retried }, retried ? `${retried} failed email(s) queued to be sent again.` : 'There were no failed emails to retry.');
  },
  async activity(req: Request, res: Response) {
    const { limit } = activityQuerySchema.parse(req.query);
    sendOk(res, { items: await adminService.activity(limit) });
  },
};
