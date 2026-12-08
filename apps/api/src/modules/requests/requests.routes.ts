/**
 * REQUESTS ROUTES — mounted at /api/requests. Every route needs a signed-in user.
 *
 *   GET    /card-theme             card colours per staff level             any role
 *   GET    /options                portal switches the screens need         any role
 *   GET    /                       the caller's queue                       any role
 *   GET    /departments            active departments                       any role
 *   GET    /job-titles             active titles of one department          any role
 *   POST   /                       new draft request                        COORDINATOR, ADMIN
 *   POST   /print-file             one PDF for many cards                   IT, ADMIN
 *   PATCH  /:id                    coordinator fixes a draft/returned one   COORDINATOR, ADMIN
 *   GET    /:id                    one request with history                 any role (view rules apply)
 *   POST   /:id/photo              upload a photo                           COORDINATOR, MARKETING, ADMIN
 *   GET    /:id/photo              download a photo                         any role (view rules apply)
 *   GET    /:id/print              one card's PDF                           IT, ADMIN
 *   POST   /:id/submit             send to HR                               COORDINATOR, ADMIN
 *   PATCH  /:id/hr                 HR corrects in place                     HR, ADMIN
 *   PATCH  /:id/it                 IT corrects a card waiting to print      IT, ADMIN
 *   POST   /:id/hr/approve         HR → Marketing                           HR, ADMIN
 *   POST   /:id/hr/return          HR sends it back                         HR, ADMIN
 *   POST   /:id/marketing/send     Marketing → IT                           MARKETING, ADMIN
 *   POST   /:id/marketing/return   Marketing sends it back                  MARKETING, ADMIN
 *   POST   /:id/it/return          IT sends it back instead of printing     IT, ADMIN
 *   POST   /:id/print              mark printed                             IT, ADMIN
 *   POST   /:id/admin/return       Admin sends it back from any stage       ADMIN
 *
 * Fixed paths (/card-theme, /departments, …) are registered before `/:id`, otherwise Express
 * would read "departments" as an id.
 */
import { Router } from 'express';
import multer from 'multer';
import { Role } from '../../generated/prisma/client.js';
import { env } from '../../config/env.js';
import { requireAuth, requireRoles } from '../../common/middleware/auth.middleware.js';
import { uploadLimit } from '../../common/middleware/rate-limit.middleware.js';
import { requestsController as c } from './requests.controller.js';

export const requestRouter = Router();

/** Photos are held in memory only long enough to be checked and re-encoded; one file per call. */
const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.MAX_UPLOAD_BYTES, files: 1, fields: 10, parts: 12, fieldSize: 64 * 1024 } });

const coordinator = requireRoles(Role.COORDINATOR, Role.ADMIN);
const hr = requireRoles(Role.HR, Role.ADMIN);
const marketing = requireRoles(Role.MARKETING, Role.ADMIN);
const it = requireRoles(Role.IT, Role.ADMIN);
const admin = requireRoles(Role.ADMIN);
/** Only these roles ever store a photo, so nobody else gets to push a 25 MB file into memory. */
const photoUploader = requireRoles(Role.COORDINATOR, Role.MARKETING, Role.ADMIN);

requestRouter.use(requireAuth);

requestRouter.get('/card-theme', c.cardTheme);
requestRouter.get('/options', c.options);
requestRouter.get('/', c.list);
requestRouter.get('/departments', c.departments);
requestRouter.get('/job-titles', c.jobTitles);
requestRouter.post('/', coordinator, c.create);
requestRouter.post('/print-file', it, c.printFile);

requestRouter.patch('/:id', coordinator, c.coordinatorEdit);
requestRouter.get('/:id', c.detail);
requestRouter.post('/:id/photo', photoUploader, uploadLimit, photoUpload.single('photo'), c.uploadPhoto);
requestRouter.get('/:id/photo', c.downloadPhoto);
requestRouter.get('/:id/print', it, c.printOne);
requestRouter.post('/:id/submit', coordinator, c.submit);

requestRouter.patch('/:id/hr', hr, c.hrEdit);
requestRouter.post('/:id/hr/approve', hr, c.hrApprove);
requestRouter.post('/:id/hr/return', hr, c.hrReturn);
requestRouter.post('/:id/marketing/send', marketing, c.marketingSend);
requestRouter.post('/:id/marketing/return', marketing, c.marketingReturn);
requestRouter.patch('/:id/it', it, c.itEdit);
requestRouter.post('/:id/it/return', it, c.itReturn);
requestRouter.post('/:id/print', it, c.markPrinted);
requestRouter.post('/:id/admin/return', admin, c.adminReturn);
