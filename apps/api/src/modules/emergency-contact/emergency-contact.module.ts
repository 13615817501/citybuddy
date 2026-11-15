import { Module } from "@nestjs/common";
import { SecretCryptoService } from "../../common/crypto/secret-crypto.service";
import { EmergencyContactController } from "./emergency-contact.controller";
import { EmergencyContactRepository } from "./emergency-contact.repository";
import { EmergencyContactService } from "./emergency-contact.service";

@Module({
  controllers: [EmergencyContactController],
  providers: [
    EmergencyContactService,
    EmergencyContactRepository,
    SecretCryptoService,
  ],
  // EmergencyContactService 被报名侧（写账号级记录）与平台侧（按用户查）复用
  exports: [
    EmergencyContactService,
    EmergencyContactRepository,
    SecretCryptoService,
  ],
})
export class EmergencyContactModule {}
