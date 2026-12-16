-- A Coordinator can be allowed to open requests for several departments. The Admin ticks them in
-- the account's checklist. Nothing is changed for existing accounts: an empty list means "only the
-- home department", exactly as before.
-- CreateTable
CREATE TABLE "CoordinatorDepartment" (
    "userId" INTEGER NOT NULL,
    "departmentId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoordinatorDepartment_pkey" PRIMARY KEY ("userId","departmentId")
);

-- CreateIndex
CREATE INDEX "CoordinatorDepartment_departmentId_idx" ON "CoordinatorDepartment"("departmentId");

-- AddForeignKey
ALTER TABLE "CoordinatorDepartment" ADD CONSTRAINT "CoordinatorDepartment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoordinatorDepartment" ADD CONSTRAINT "CoordinatorDepartment_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;
