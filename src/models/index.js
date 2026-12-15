import AgentCredential from "./AgentCredential.js";
import SyncRun from "./SyncRun.js";
import Business from "./Business.js";
import PlatformAdmin from "./PlatformAdmin.js";
import PlatformSession from "./PlatformSession.js";
import SupportTicket from "./SupportTicket.js";
import AuditEvent from "./AuditEvent.js";
import Invoice from "./Invoice.js";
import AccountToken from "./AccountToken.js";
import MailMessage from "./MailMessage.js";
import DailyMetric from "./DailyMetric.js";
import Pharmacy from "./Pharmacy.js";
import User from "./User.js";
import RegistrationChallenge from "./RegistrationChallenge.js";
export { RegistrationChallenge };
import Session from "./Session.js";
import Medicine from "./Medicine.js";
import Licence from "./Licence.js";
import Pharmacist from "./Pharmacist.js";
for (const model of [User, Medicine, Licence, Pharmacist]) {
  Pharmacy.hasMany(model, {
    foreignKey: { name: "pharmacyId", allowNull: false },
    onDelete: "CASCADE",
  });
  model.belongsTo(Pharmacy, {
    foreignKey: { name: "pharmacyId", allowNull: false },
  });
}
User.hasMany(Session, {
  foreignKey: { name: "userId", allowNull: false },
  onDelete: "CASCADE",
});
Session.belongsTo(User, { foreignKey: { name: "userId", allowNull: false } });

export { Pharmacy, User, Session, Medicine, Licence, Pharmacist };

Business.hasMany(Pharmacy, {
  foreignKey: { name: "businessId", allowNull: true },
});
Pharmacy.belongsTo(Business, {
  foreignKey: { name: "businessId", allowNull: true },
});
Business.hasMany(User, { foreignKey: { name: "businessId", allowNull: true } });
User.belongsTo(Business, {
  foreignKey: { name: "businessId", allowNull: true },
});
PlatformAdmin.hasMany(PlatformSession, {
  foreignKey: { name: "platformAdminId", allowNull: false },
  onDelete: "CASCADE",
});
PlatformSession.belongsTo(PlatformAdmin, {
  foreignKey: { name: "platformAdminId", allowNull: false },
});
for (const Model of [
  SupportTicket,
  AuditEvent,
  Invoice,
  DailyMetric,
  AgentCredential,
  SyncRun,
]) {
  Pharmacy.hasMany(Model, {
    foreignKey: { name: "pharmacyId", allowNull: false },
    onDelete: "CASCADE",
  });
  Model.belongsTo(Pharmacy, {
    foreignKey: { name: "pharmacyId", allowNull: false },
  });
}
export {
  Business,
  PlatformAdmin,
  PlatformSession,
  SupportTicket,
  AuditEvent,
  Invoice,
  AccountToken,
  MailMessage,
  DailyMetric,
};

export { AgentCredential, SyncRun };

export { GeoCountry, GeoState, GeoCity } from "./Geography.js";

export { default as PartnerApplication } from "./PartnerApplication.js";
export { default as QrCode } from "./QrCode.js";
export { default as QrCodeAssignmentHistory } from "./QrCodeAssignmentHistory.js";
