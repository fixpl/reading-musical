-- 기존 접수번호는 안내 메일에 포함되었으므로 공개 조회를 허용하지 않는다.
ALTER TABLE "inquiries" ADD COLUMN "lookup_receipt_private" BOOLEAN NOT NULL DEFAULT false;
