-- MySQL dump 10.13  Distrib 8.0.46, for Win64 (x86_64)
--
-- Host: 127.0.0.1    Database: bsc_hrms
-- ------------------------------------------------------
-- Server version	8.0.46

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Current Database: `bsc_hrms`
--

CREATE DATABASE /*!32312 IF NOT EXISTS*/ `bsc_hrms` /*!40100 DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci */ /*!80016 DEFAULT ENCRYPTION='N' */;

USE `bsc_hrms`;

--
-- Table structure for table `_prisma_migrations`
--

DROP TABLE IF EXISTS `_prisma_migrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `_prisma_migrations` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `checksum` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `finished_at` datetime(3) DEFAULT NULL,
  `migration_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `logs` text COLLATE utf8mb4_unicode_ci,
  `rolled_back_at` datetime(3) DEFAULT NULL,
  `started_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `applied_steps_count` int unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `_prisma_migrations`
--

LOCK TABLES `_prisma_migrations` WRITE;
/*!40000 ALTER TABLE `_prisma_migrations` DISABLE KEYS */;
INSERT INTO `_prisma_migrations` VALUES ('ebb854e1-7027-4507-acc1-9789293b297e','e9f1034911e5c921b8b22699507f412b66bb00a027a1aa9b76f8f63f94877a56','2026-11-30 06:51:50.396','20261130065144_complete_schema',NULL,NULL,'2026-11-30 06:51:44.705',1);
/*!40000 ALTER TABLE `_prisma_migrations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `assets`
--

DROP TABLE IF EXISTS `assets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `assets` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `category` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `serialNumber` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `model` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `manufacturer` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `purchaseDate` date DEFAULT NULL,
  `purchaseValue` double DEFAULT NULL,
  `currentValue` double DEFAULT NULL,
  `condition` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NEW',
  `locationId` int DEFAULT NULL,
  `assignedToId` int DEFAULT NULL,
  `status` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'AVAILABLE',
  `warrantyExpiry` date DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `assets_code_key` (`code`),
  KEY `assets_category_idx` (`category`),
  KEY `assets_status_idx` (`status`),
  KEY `assets_assignedToId_idx` (`assignedToId`),
  KEY `assets_locationId_fkey` (`locationId`),
  CONSTRAINT `assets_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `employees` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `assets_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `assets`
--

LOCK TABLES `assets` WRITE;
/*!40000 ALTER TABLE `assets` DISABLE KEYS */;
/*!40000 ALTER TABLE `assets` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `audit_logs`
--

DROP TABLE IF EXISTS `audit_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `audit_logs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `actorId` int DEFAULT NULL,
  `actorName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `action` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entity` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entityId` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `details` text COLLATE utf8mb4_unicode_ci,
  `ip` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userAgent` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `actorRole` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `result` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `referenceId` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `employeeCode` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `audit_logs_entity_entityId_idx` (`entity`,`entityId`),
  KEY `audit_logs_actorId_idx` (`actorId`),
  KEY `audit_logs_createdAt_idx` (`createdAt`),
  KEY `audit_logs_action_idx` (`action`),
  KEY `audit_logs_referenceId_idx` (`referenceId`),
  CONSTRAINT `audit_logs_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=98 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `audit_logs`
--

LOCK TABLES `audit_logs` WRITE;
/*!40000 ALTER TABLE `audit_logs` DISABLE KEYS */;
INSERT INTO `audit_logs` VALUES (1,1,'System Administrator','LOGIN','user','1',NULL,'10.66.175.164',NULL,'2026-11-30 06:54:10.006',NULL,NULL,NULL,NULL),(2,1,'System Administrator','LOGIN','user','1',NULL,'10.0.30.100',NULL,'2026-11-30 06:54:10.649',NULL,NULL,NULL,NULL),(3,NULL,NULL,'REGISTRATION_SUBMITTED','employee_registration','1','Reference REG-20261130-812347','10.143.84.34',NULL,'2026-11-30 06:54:12.602',NULL,NULL,NULL,NULL),(4,1,'System Administrator','REGISTRATION_APPROVED','employee','1','Registration REG-20261130-812347 approved; employee ID BSC0001','10.186.170.53',NULL,'2026-11-30 06:54:13.371',NULL,NULL,NULL,NULL),(5,1,'System Administrator','SENSITIVE_DATA_VIEWED','employee','1','Revealed Aadhaar/PAN/bank details for BSC0001','10.186.170.53',NULL,'2026-11-30 06:54:14.457',NULL,NULL,NULL,NULL),(6,1,'System Administrator','EMPLOYEE_LOOKUP','employee','1','BSC0001','10.186.170.53',NULL,'2026-11-30 06:54:15.986',NULL,NULL,NULL,NULL),(7,1,'System Administrator','QR_REGENERATED','employee','1',NULL,'10.186.170.53',NULL,'2026-11-30 06:54:16.066',NULL,NULL,NULL,NULL),(8,1,'System Administrator','QR_SCANNED','employee','1','BSC0001','10.186.170.53',NULL,'2026-11-30 06:54:16.097',NULL,NULL,NULL,NULL),(9,1,'System Administrator','QR_REVOKED','employee','1',NULL,'10.186.170.53',NULL,'2026-11-30 06:54:16.129',NULL,NULL,NULL,NULL),(10,1,'System Administrator','QR_REGENERATED','employee','1',NULL,'10.186.170.53',NULL,'2026-11-30 06:54:16.196',NULL,NULL,NULL,NULL),(11,1,'System Administrator','EMPLOYEE_PHOTO_UPDATED','employee','1',NULL,'10.186.170.53',NULL,'2026-11-30 06:54:16.736',NULL,NULL,NULL,NULL),(12,1,'System Administrator','EMPLOYEE_STATUS_CHANGED','employee','1','BSC0001: ACTIVE → ON_LEAVE','10.186.170.53',NULL,'2026-11-30 06:54:17.293',NULL,NULL,NULL,NULL),(13,1,'System Administrator','EMPLOYEE_STATUS_CHANGED','employee','1','BSC0001: ON_LEAVE → ACTIVE','10.186.170.53',NULL,'2026-11-30 06:54:17.336',NULL,NULL,NULL,NULL),(14,1,'System Administrator','DOCUMENT_UPLOADED','employee_document','1','BSC0001 — Aadhaar card v1','10.186.170.53',NULL,'2026-11-30 06:54:17.947',NULL,NULL,NULL,NULL),(15,1,'System Administrator','DOCUMENT_VERIFICATION','employee_document','1','Aadhaar card → VERIFIED','10.186.170.53',NULL,'2026-11-30 06:54:19.145',NULL,NULL,NULL,NULL),(16,1,'System Administrator','DOCUMENT_UPLOADED','employee_document','2','BSC0001 — Aadhaar card v2','10.186.170.53',NULL,'2026-11-30 06:54:19.228',NULL,NULL,NULL,NULL),(17,1,'System Administrator','USER_CREATED','user','3','exec649183@bsctextiles.com (HR Executive)','10.186.170.53',NULL,'2026-11-30 06:54:20.968',NULL,NULL,NULL,NULL),(18,1,'System Administrator','USER_CREATED','user','4','mgr649183@bsctextiles.com (Location Manager)','10.186.170.53',NULL,'2026-11-30 06:54:21.026',NULL,NULL,NULL,NULL),(19,NULL,'Test Executive','LOGIN','user','3',NULL,'10.82.82.162',NULL,'2026-11-30 06:54:21.091',NULL,NULL,NULL,NULL),(20,NULL,'Test Manager','LOGIN','user','4',NULL,'10.61.27.47',NULL,'2026-11-30 06:54:21.150',NULL,NULL,NULL,NULL),(21,1,'System Administrator','USER_DEACTIVATED','user','3','exec649183@bsctextiles.com','10.186.170.53',NULL,'2026-11-30 06:54:22.850',NULL,NULL,NULL,NULL),(22,1,'System Administrator','USER_DEACTIVATED','user','4','mgr649183@bsctextiles.com','10.186.170.53',NULL,'2026-11-30 06:54:22.886',NULL,NULL,NULL,NULL),(23,1,'System Administrator','SETTINGS_UPDATED','system_settings',NULL,'company_tagline',NULL,NULL,'2026-11-30 06:54:38.881',NULL,NULL,NULL,NULL),(24,2,'HR Administrator','LOGIN','user','2',NULL,'10.18.52.51',NULL,'2026-11-30 06:54:38.967',NULL,NULL,NULL,NULL),(25,2,'HR Administrator','LOGOUT','user','2',NULL,NULL,NULL,'2026-11-30 06:54:39.636',NULL,NULL,NULL,NULL),(26,1,'System Administrator','EMPLOYEE_DELETED','employee','1','BSC0001 — Test Employee','10.186.170.53',NULL,'2026-11-30 06:54:39.709',NULL,NULL,NULL,NULL),(27,1,'System Administrator','LOGIN','user','1',NULL,'10.70.165.124',NULL,'2026-11-30 06:54:40.142',NULL,NULL,NULL,NULL),(28,1,'System Administrator','ORG_DEPARTMENTS_CREATED','departments','28','QA Dept 1679960',NULL,NULL,'2026-11-30 06:54:41.835',NULL,NULL,NULL,NULL),(29,1,'System Administrator','ORG_SECTIONS_CREATED','sections','50','QA Section',NULL,NULL,'2026-11-30 06:54:41.870',NULL,NULL,NULL,NULL),(30,1,'System Administrator','ORG_SUBSECTIONS_CREATED','subsections','97','QA Subsection',NULL,NULL,'2026-11-30 06:54:41.897',NULL,NULL,NULL,NULL),(31,1,'System Administrator','ORG_DEPARTMENTS_CREATED','departments','29','QA Dept Two 1679960',NULL,NULL,'2026-11-30 06:54:41.988',NULL,NULL,NULL,NULL),(32,1,'System Administrator','ORG_SECTIONS_CREATED','sections','52','QA Section Two',NULL,NULL,'2026-11-30 06:54:42.021',NULL,NULL,NULL,NULL),(33,1,'System Administrator','ORG_DEPARTMENTS_UPDATED','departments','28','QA Dept 1679960',NULL,NULL,'2026-11-30 06:54:42.154',NULL,NULL,NULL,NULL),(34,1,'System Administrator','ORG_DEPARTMENTS_UPDATED','departments','28','QA Dept 1679960',NULL,NULL,'2026-11-30 06:54:42.207',NULL,NULL,NULL,NULL),(35,NULL,NULL,'REGISTRATION_SUBMITTED','employee_registration','2','Reference REG-20261130-980D48','10.126.34.156',NULL,'2026-11-30 06:54:42.310',NULL,NULL,NULL,NULL),(36,1,'System Administrator','REGISTRATION_APPROVED','employee','2','Registration REG-20261130-980D48 approved; employee ID BSC0002','::ffff:127.0.0.1',NULL,'2026-11-30 06:54:42.427',NULL,NULL,NULL,NULL),(37,NULL,NULL,'REGISTRATION_SUBMITTED','employee_registration','3','Reference REG-20261130-A9A187','10.34.138.115',NULL,'2026-11-30 06:54:42.519',NULL,NULL,NULL,NULL),(38,1,'System Administrator','EMPLOYEE_UPDATED','employee','2','BSC0002 details edited','::ffff:127.0.0.1',NULL,'2026-11-30 06:54:42.662',NULL,NULL,NULL,NULL),(39,1,'System Administrator','EMPLOYEE_TRANSFERRED','employee','2','BSC0002: QA Dept 1679960 › QA Section › QA Subsection → QA Dept Two 1679960 › QA Section Two — QA transfer','::ffff:127.0.0.1',NULL,'2026-11-30 06:54:43.914',NULL,NULL,NULL,NULL),(40,1,'System Administrator','LOGIN','user','1',NULL,'10.7.188.51',NULL,'2026-11-30 06:54:45.069',NULL,NULL,NULL,NULL),(41,1,'System Administrator','LOGIN','user','1',NULL,'10.183.168.189',NULL,'2026-11-30 07:02:35.712',NULL,NULL,NULL,NULL),(42,1,'System Administrator','LOGIN','user','1',NULL,'10.102.198.172',NULL,'2026-11-30 07:02:36.076',NULL,NULL,NULL,NULL),(43,NULL,NULL,'REGISTRATION_SUBMITTED','employee_registration','4','Reference REG-20261130-CF2B72','10.21.189.140',NULL,'2026-11-30 07:02:37.217',NULL,NULL,NULL,NULL),(44,1,'System Administrator','REGISTRATION_APPROVED','employee','3','Registration REG-20261130-CF2B72 approved; employee ID BSC0003','10.0.42.69',NULL,'2026-11-30 07:02:37.540',NULL,NULL,NULL,NULL),(45,1,'System Administrator','SENSITIVE_DATA_VIEWED','employee','3','Revealed Aadhaar/PAN/bank details for BSC0003','10.0.42.69',NULL,'2026-11-30 07:02:38.107',NULL,NULL,NULL,NULL),(46,1,'System Administrator','EMPLOYEE_LOOKUP','employee','3','BSC0003','10.0.42.69',NULL,'2026-11-30 07:02:38.911',NULL,NULL,NULL,NULL),(47,1,'System Administrator','QR_REGENERATED','employee','3',NULL,'10.0.42.69',NULL,'2026-11-30 07:02:38.979',NULL,NULL,NULL,NULL),(48,1,'System Administrator','QR_SCANNED','employee','3','BSC0003','10.0.42.69',NULL,'2026-11-30 07:02:39.019',NULL,NULL,NULL,NULL),(49,1,'System Administrator','QR_REVOKED','employee','3',NULL,'10.0.42.69',NULL,'2026-11-30 07:02:39.048',NULL,NULL,NULL,NULL),(50,1,'System Administrator','QR_REGENERATED','employee','3',NULL,'10.0.42.69',NULL,'2026-11-30 07:02:39.108',NULL,NULL,NULL,NULL),(51,1,'System Administrator','EMPLOYEE_PHOTO_UPDATED','employee','3',NULL,'10.0.42.69',NULL,'2026-11-30 07:02:39.342',NULL,NULL,NULL,NULL),(52,1,'System Administrator','EMPLOYEE_STATUS_CHANGED','employee','3','BSC0003: ACTIVE → ON_LEAVE','10.0.42.69',NULL,'2026-11-30 07:02:39.629',NULL,NULL,NULL,NULL),(53,1,'System Administrator','EMPLOYEE_STATUS_CHANGED','employee','3','BSC0003: ON_LEAVE → ACTIVE','10.0.42.69',NULL,'2026-11-30 07:02:39.670',NULL,NULL,NULL,NULL),(54,1,'System Administrator','DOCUMENT_UPLOADED','employee_document','3','BSC0003 — Aadhaar card v1','10.0.42.69',NULL,'2026-11-30 07:02:40.070',NULL,NULL,NULL,NULL),(55,1,'System Administrator','DOCUMENT_VERIFICATION','employee_document','3','Aadhaar card → VERIFIED','10.0.42.69',NULL,'2026-11-30 07:02:40.741',NULL,NULL,NULL,NULL),(56,1,'System Administrator','DOCUMENT_UPLOADED','employee_document','4','BSC0003 — Aadhaar card v2','10.0.42.69',NULL,'2026-11-30 07:02:40.832',NULL,NULL,NULL,NULL),(57,1,'System Administrator','USER_CREATED','user','5','exec154862@bsctextiles.com (HR Executive)','10.0.42.69',NULL,'2026-11-30 07:02:42.571',NULL,NULL,NULL,NULL),(58,1,'System Administrator','USER_CREATED','user','6','mgr154862@bsctextiles.com (Location Manager)','10.0.42.69',NULL,'2026-11-30 07:02:42.648',NULL,NULL,NULL,NULL),(59,NULL,'Test Executive','LOGIN','user','5',NULL,'10.133.35.103',NULL,'2026-11-30 07:02:42.749',NULL,NULL,NULL,NULL),(60,NULL,'Test Manager','LOGIN','user','6',NULL,'10.2.43.168',NULL,'2026-11-30 07:02:42.871',NULL,NULL,NULL,NULL),(61,1,'System Administrator','USER_DEACTIVATED','user','5','exec154862@bsctextiles.com','10.0.42.69',NULL,'2026-11-30 07:02:44.902',NULL,NULL,NULL,NULL),(62,1,'System Administrator','USER_DEACTIVATED','user','6','mgr154862@bsctextiles.com','10.0.42.69',NULL,'2026-11-30 07:02:44.943',NULL,NULL,NULL,NULL),(63,1,'System Administrator','LOGIN','user','1',NULL,'::1',NULL,'2026-11-30 07:07:25.635',NULL,NULL,NULL,NULL),(64,NULL,NULL,'REGISTRATION_SUBMITTED','employee_registration','5','Reference REG-20261130-6F47FA','::1',NULL,'2026-11-30 07:37:51.172',NULL,NULL,NULL,NULL),(65,1,'System Administrator','DOCUMENT_VERIFICATION','employee_document','4','Aadhaar card → VERIFIED','::1',NULL,'2026-11-30 07:42:10.042',NULL,NULL,NULL,NULL),(66,1,'System Administrator','LOGIN','user','1',NULL,'127.0.0.1',NULL,'2026-12-01 17:23:50.488',NULL,NULL,NULL,NULL),(67,1,'System Administrator','LOGIN','user','1',NULL,'127.0.0.1',NULL,'2026-12-01 17:25:50.535',NULL,NULL,NULL,NULL),(68,1,'System Administrator','LOGIN','user','1',NULL,'127.0.0.1',NULL,'2026-12-01 17:34:37.727',NULL,NULL,NULL,NULL),(69,1,'System Administrator','LOGIN','user','1',NULL,'127.0.0.1',NULL,'2026-12-01 17:37:29.563',NULL,NULL,NULL,NULL),(70,1,'System Administrator','LOGIN_FAILED','user','1','Invalid password ***REDACTED***','127.0.0.1','curl/8.22.0','2026-12-01 17:37:29.663',NULL,'FAILED',NULL,NULL),(71,1,'System Administrator','LOGIN','user','1',NULL,'127.0.0.1',NULL,'2026-12-01 17:45:53.255',NULL,NULL,NULL,NULL),(72,2,'HR Administrator','LOGIN','user','2',NULL,'127.0.0.1',NULL,'2026-12-01 17:46:29.032',NULL,NULL,NULL,NULL),(73,1,'System Administrator','LOGIN_FAILED','user','1','Invalid password ***REDACTED***','127.0.0.1','curl/8.22.0','2026-12-01 17:46:29.154',NULL,'FAILED',NULL,NULL),(74,1,'System Administrator','LOGIN','user','1',NULL,'127.0.0.1',NULL,'2026-12-01 17:49:54.270',NULL,NULL,NULL,NULL),(75,1,'System Administrator','LOGIN_FAILED','user','1','Invalid password ***REDACTED***','127.0.0.1','curl/8.22.0','2026-12-01 17:49:54.364',NULL,'FAILED',NULL,NULL),(76,1,'System Administrator','LOGIN','user','1',NULL,'127.0.0.1',NULL,'2026-12-01 18:50:28.160',NULL,NULL,NULL,NULL),(77,2,'HR Administrator','LOGIN','user','2',NULL,'127.0.0.1',NULL,'2026-12-01 18:59:32.377',NULL,NULL,NULL,NULL),(78,1,'System Administrator','LOGIN','user','1',NULL,'10.154.118.138',NULL,'2026-12-01 19:09:21.385',NULL,NULL,NULL,NULL),(79,1,'System Administrator','LOGIN_FAILED','user','1','Invalid password ***REDACTED***','10.66.36.153','node','2026-12-01 19:09:24.272',NULL,'FAILED',NULL,NULL),(80,1,'System Administrator','LOGIN','user','1',NULL,'10.68.137.24',NULL,'2026-12-01 19:09:24.349',NULL,NULL,NULL,NULL),(81,1,'System Administrator','USER_CREATED','user','7','exec357034@bsctextiles.com (HR Executive)','10.97.81.149',NULL,'2026-12-01 19:10:05.676',NULL,NULL,NULL,NULL),(82,1,'System Administrator','USER_CREATED','user','8','mgr357034@bsctextiles.com (Location Manager)','10.97.81.149',NULL,'2026-12-01 19:10:05.788',NULL,NULL,NULL,NULL),(83,7,'Test Executive','LOGIN','user','7',NULL,'10.152.11.117',NULL,'2026-12-01 19:10:05.922',NULL,NULL,NULL,NULL),(84,8,'Test Manager','LOGIN','user','8',NULL,'10.163.186.102',NULL,'2026-12-01 19:10:06.036',NULL,NULL,NULL,NULL),(85,1,'System Administrator','USER_DEACTIVATED','user','7','exec357034@bsctextiles.com','10.97.81.149',NULL,'2026-12-01 19:10:12.247',NULL,NULL,NULL,NULL),(86,1,'System Administrator','USER_DEACTIVATED','user','8','mgr357034@bsctextiles.com','10.97.81.149',NULL,'2026-12-01 19:10:12.292',NULL,NULL,NULL,NULL),(87,1,'System Administrator','SETTINGS_UPDATED','system_settings',NULL,'company_tagline',NULL,NULL,'2026-12-01 19:10:18.864',NULL,NULL,NULL,NULL),(88,2,'HR Administrator','LOGIN','user','2',NULL,'10.151.32.133',NULL,'2026-12-01 19:10:18.975',NULL,NULL,NULL,NULL),(89,1,'System Administrator','LOGIN','user','1',NULL,'10.124.73.106',NULL,'2026-12-01 19:10:19.308',NULL,NULL,NULL,NULL),(90,1,'System Administrator','LOGIN','user','1',NULL,'10.135.61.48',NULL,'2026-12-01 19:10:19.673',NULL,NULL,NULL,NULL),(91,1,'System Administrator','ORG_DEPARTMENTS_CREATED','departments','30','QA Dept 2419440',NULL,NULL,'2026-12-01 19:10:24.627',NULL,NULL,NULL,NULL),(92,1,'System Administrator','ORG_SECTIONS_CREATED','sections','53','QA Section',NULL,NULL,'2026-12-01 19:10:24.675',NULL,NULL,NULL,NULL),(93,1,'System Administrator','ORG_SUBSECTIONS_CREATED','subsections','98','QA Subsection',NULL,NULL,'2026-12-01 19:10:24.707',NULL,NULL,NULL,NULL),(94,1,'System Administrator','ORG_DEPARTMENTS_CREATED','departments','31','QA Dept Two 2419440',NULL,NULL,'2026-12-01 19:10:24.769',NULL,NULL,NULL,NULL),(95,1,'System Administrator','ORG_SECTIONS_CREATED','sections','55','QA Section Two',NULL,NULL,'2026-12-01 19:10:24.817',NULL,NULL,NULL,NULL),(96,1,'System Administrator','ORG_DEPARTMENTS_UPDATED','departments','30','QA Dept 2419440',NULL,NULL,'2026-12-01 19:10:24.946',NULL,NULL,NULL,NULL),(97,1,'System Administrator','ORG_DEPARTMENTS_UPDATED','departments','30','QA Dept 2419440',NULL,NULL,'2026-12-01 19:10:25.009',NULL,NULL,NULL,NULL);
/*!40000 ALTER TABLE `audit_logs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `birthday_notifications`
--

DROP TABLE IF EXISTS `birthday_notifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `birthday_notifications` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `employeeCode` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeName` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `locationId` int DEFAULT NULL,
  `locationName` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `departmentName` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `notificationDate` date NOT NULL,
  `notifiedUserIds` json NOT NULL,
  `type` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'BIRTHDAY_TODAY',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `sentAt` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `birthday_notifications_employeeId_notificationDate_type_key` (`employeeId`,`notificationDate`,`type`),
  KEY `birthday_notifications_employeeId_idx` (`employeeId`),
  KEY `birthday_notifications_notificationDate_idx` (`notificationDate`),
  KEY `birthday_notifications_locationId_idx` (`locationId`),
  KEY `birthday_notifications_type_idx` (`type`),
  CONSTRAINT `birthday_notifications_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `birthday_notifications`
--

LOCK TABLES `birthday_notifications` WRITE;
/*!40000 ALTER TABLE `birthday_notifications` DISABLE KEYS */;
/*!40000 ALTER TABLE `birthday_notifications` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `birthday_wishes`
--

DROP TABLE IF EXISTS `birthday_wishes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `birthday_wishes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `senderId` int NOT NULL,
  `senderName` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `message` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `isPredefined` tinyint(1) NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `birthday_wishes_employeeId_idx` (`employeeId`),
  KEY `birthday_wishes_senderId_idx` (`senderId`),
  KEY `birthday_wishes_createdAt_idx` (`createdAt`),
  CONSTRAINT `birthday_wishes_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `birthday_wishes_senderId_fkey` FOREIGN KEY (`senderId`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `birthday_wishes`
--

LOCK TABLES `birthday_wishes` WRITE;
/*!40000 ALTER TABLE `birthday_wishes` DISABLE KEYS */;
/*!40000 ALTER TABLE `birthday_wishes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `department_assignment_history`
--

DROP TABLE IF EXISTS `department_assignment_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `department_assignment_history` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `fromDepartmentId` int DEFAULT NULL,
  `toDepartmentId` int DEFAULT NULL,
  `fromPath` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `toPath` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `changedById` int DEFAULT NULL,
  `effectiveAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `department_assignment_history_employeeId_effectiveAt_idx` (`employeeId`,`effectiveAt`),
  KEY `department_assignment_history_toDepartmentId_idx` (`toDepartmentId`),
  KEY `department_assignment_history_fromDepartmentId_fkey` (`fromDepartmentId`),
  KEY `department_assignment_history_changedById_fkey` (`changedById`),
  CONSTRAINT `department_assignment_history_changedById_fkey` FOREIGN KEY (`changedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `department_assignment_history_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `department_assignment_history_fromDepartmentId_fkey` FOREIGN KEY (`fromDepartmentId`) REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `department_assignment_history_toDepartmentId_fkey` FOREIGN KEY (`toDepartmentId`) REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `department_assignment_history`
--

LOCK TABLES `department_assignment_history` WRITE;
/*!40000 ALTER TABLE `department_assignment_history` DISABLE KEYS */;
/*!40000 ALTER TABLE `department_assignment_history` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `departments`
--

DROP TABLE IF EXISTS `departments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `departments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `code` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `storeId` int DEFAULT NULL,
  `floorId` int DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `departments_name_key` (`name`),
  UNIQUE KEY `departments_code_key` (`code`),
  KEY `departments_storeId_idx` (`storeId`),
  KEY `departments_floorId_idx` (`floorId`),
  KEY `departments_isActive_idx` (`isActive`),
  CONSTRAINT `departments_floorId_fkey` FOREIGN KEY (`floorId`) REFERENCES `floors` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `departments_storeId_fkey` FOREIGN KEY (`storeId`) REFERENCES `locations` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=32 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `departments`
--

LOCK TABLES `departments` WRITE;
/*!40000 ALTER TABLE `departments` DISABLE KEYS */;
INSERT INTO `departments` VALUES (1,'Sales',NULL,NULL,NULL,NULL,1,0,'2026-11-30 06:52:00.186','2026-11-30 06:52:00.186'),(2,'Accounts','ಲೆಕ್ಕಪತ್ರ',NULL,NULL,NULL,1,16,'2026-11-30 06:52:00.208','2026-11-30 06:52:00.733'),(3,'HR & Admin',NULL,NULL,NULL,NULL,1,0,'2026-11-30 06:52:00.223','2026-11-30 06:52:00.223'),(4,'Warehouse',NULL,NULL,NULL,NULL,1,0,'2026-11-30 06:52:00.233','2026-11-30 06:52:00.233'),(5,'Tailoring',NULL,NULL,NULL,NULL,1,0,'2026-11-30 06:52:00.245','2026-11-30 06:52:00.245'),(6,'IT','ಮಾಹಿತಿ ತಂತ್ರಜ್ಞಾನ',NULL,NULL,NULL,1,21,'2026-11-30 06:52:00.260','2026-11-30 06:52:00.831'),(7,'Security','ಭದ್ರತೆ',NULL,NULL,NULL,1,18,'2026-11-30 06:52:00.272','2026-11-30 06:52:00.784'),(8,'Housekeeping','ಮನೆ ನಿರ್ವಹಣೆ',NULL,NULL,NULL,1,19,'2026-11-30 06:52:00.282','2026-11-30 06:52:00.802'),(9,'Sarees','ಸೀರೆಗಳು',NULL,NULL,NULL,1,1,'2026-11-30 06:52:00.301','2026-11-30 06:52:00.301'),(10,'Men\'s Wear','ಪುರುಷರ ಉಡುಪು',NULL,NULL,NULL,1,2,'2026-11-30 06:52:00.337','2026-11-30 06:52:00.337'),(11,'Women\'s Wear','ಮಹಿಳೆಯರ ಉಡುಪು',NULL,NULL,NULL,1,3,'2026-11-30 06:52:00.395','2026-11-30 06:52:00.395'),(12,'Kids\' Wear','ಮಕ್ಕಳ ಉಡುಪು',NULL,NULL,NULL,1,4,'2026-11-30 06:52:00.437','2026-11-30 06:52:00.437'),(13,'Cosmetics','ಸೌಂದರ್ಯವರ್ಧಕಗಳು',NULL,NULL,NULL,1,5,'2026-11-30 06:52:00.492','2026-11-30 06:52:00.492'),(14,'Accessories','ಪರಿಕರಗಳು',NULL,NULL,NULL,1,6,'2026-11-30 06:52:00.524','2026-11-30 06:52:00.524'),(15,'Footwear','ಪಾದರಕ್ಷೆಗಳು',NULL,NULL,NULL,1,7,'2026-11-30 06:52:00.548','2026-11-30 06:52:00.548'),(16,'Home Furnishing','ಮನೆ ಅಲಂಕರಣ',NULL,NULL,NULL,1,8,'2026-11-30 06:52:00.564','2026-11-30 06:52:00.564'),(17,'Fabrics','ಬಟ್ಟೆಗಳು',NULL,NULL,NULL,1,9,'2026-11-30 06:52:00.584','2026-11-30 06:52:00.584'),(18,'Innerwear','ಒಳ ಉಡುಪು',NULL,NULL,NULL,1,10,'2026-11-30 06:52:00.605','2026-11-30 06:52:00.605'),(19,'Billing','ಬಿಲ್ಲಿಂಗ್',NULL,NULL,NULL,1,11,'2026-11-30 06:52:00.628','2026-11-30 06:52:00.628'),(20,'Inventory','ದಾಸ್ತಾನು',NULL,NULL,NULL,1,12,'2026-11-30 06:52:00.650','2026-11-30 06:52:00.650'),(21,'Visual Merchandising','ದೃಶ್ಯ ಮಾರಾಟ ಪ್ರದರ್ಶನ',NULL,NULL,NULL,1,13,'2026-11-30 06:52:00.669','2026-11-30 06:52:00.669'),(22,'Human Resources','ಮಾನವ ಸಂಪನ್ಮೂಲ',NULL,NULL,NULL,1,14,'2026-11-30 06:52:00.691','2026-11-30 06:52:00.691'),(23,'Salary and Payroll','ಸಂಬಳ ಮತ್ತು ಪೇರೋಲ್',NULL,NULL,NULL,1,15,'2026-11-30 06:52:00.712','2026-11-30 06:52:00.712'),(24,'Customer Service','ಗ್ರಾಹಕ ಸೇವೆ',NULL,NULL,NULL,1,17,'2026-11-30 06:52:00.765','2026-11-30 06:52:00.765'),(25,'Administration','ಆಡಳಿತ',NULL,NULL,NULL,1,20,'2026-11-30 06:52:00.816','2026-11-30 06:52:00.816'),(26,'Marketing','ಮಾರ್ಕೆಟಿಂಗ್',NULL,NULL,NULL,1,22,'2026-11-30 06:52:00.848','2026-11-30 06:52:00.848'),(27,'E-commerce','ಇ-ಕಾಮರ್ಸ್',NULL,NULL,NULL,1,23,'2026-11-30 06:52:00.865','2026-11-30 06:52:00.865'),(30,'QA Dept 2419440',NULL,NULL,NULL,NULL,1,99,'2026-12-01 19:10:24.624','2026-12-01 13:40:25.001'),(31,'QA Dept Two 2419440',NULL,NULL,NULL,NULL,1,99,'2026-12-01 19:10:24.767','2026-12-01 13:40:24.766');
/*!40000 ALTER TABLE `departments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `designations`
--

DROP TABLE IF EXISTS `designations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `designations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `code` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `designations_name_key` (`name`),
  UNIQUE KEY `designations_code_key` (`code`),
  KEY `designations_isActive_idx` (`isActive`)
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `designations`
--

LOCK TABLES `designations` WRITE;
/*!40000 ALTER TABLE `designations` DISABLE KEYS */;
INSERT INTO `designations` VALUES (1,'Showroom Manager',NULL,NULL,1,0,'2026-11-30 06:52:01.700','2026-11-30 06:52:01.700'),(2,'Assistant Manager',NULL,NULL,1,0,'2026-11-30 06:52:01.705','2026-11-30 06:52:01.705'),(3,'Sales Executive',NULL,NULL,1,0,'2026-11-30 06:52:01.708','2026-11-30 06:52:01.708'),(4,'Cashier',NULL,NULL,1,0,'2026-11-30 06:52:01.711','2026-11-30 06:52:01.711'),(5,'Accountant',NULL,NULL,1,0,'2026-11-30 06:52:01.714','2026-11-30 06:52:01.714'),(6,'HR Executive',NULL,NULL,1,0,'2026-11-30 06:52:01.717','2026-11-30 06:52:01.717'),(7,'HR Manager',NULL,NULL,1,0,'2026-11-30 06:52:01.721','2026-11-30 06:52:01.721'),(8,'Tailor',NULL,NULL,1,0,'2026-11-30 06:52:01.724','2026-11-30 06:52:01.724'),(9,'Store Keeper',NULL,NULL,1,0,'2026-11-30 06:52:01.728','2026-11-30 06:52:01.728'),(10,'Security Guard',NULL,NULL,1,0,'2026-11-30 06:52:01.733','2026-11-30 06:52:01.733'),(11,'IT Support Engineer',NULL,NULL,1,0,'2026-11-30 06:52:01.736','2026-11-30 06:52:01.736'),(12,'Housekeeping Staff',NULL,NULL,1,0,'2026-11-30 06:52:01.740','2026-11-30 06:52:01.740');
/*!40000 ALTER TABLE `designations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `document_categories`
--

DROP TABLE IF EXISTS `document_categories`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `document_categories` (
  `id` int NOT NULL AUTO_INCREMENT,
  `group` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PERSONAL',
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `code` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isMandatory` tinyint(1) NOT NULL DEFAULT '0',
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `document_categories_name_key` (`name`),
  KEY `document_categories_group_idx` (`group`),
  KEY `document_categories_isActive_idx` (`isActive`)
) ENGINE=InnoDB AUTO_INCREMENT=55 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `document_categories`
--

LOCK TABLES `document_categories` WRITE;
/*!40000 ALTER TABLE `document_categories` DISABLE KEYS */;
INSERT INTO `document_categories` VALUES (1,'PERSONAL','Identity Documents',NULL,NULL,NULL,0,1,1,'2026-11-30 06:52:01.793','2026-11-30 06:52:01.793'),(2,'PERSONAL','Address Proof',NULL,'PERSONAL_ADDRESS_PROOF','Electricity / Water / Domicile bill',0,1,7,'2026-11-30 06:52:01.798','2026-11-30 06:58:17.820'),(3,'PERSONAL','Educational Certificates',NULL,NULL,NULL,0,1,3,'2026-11-30 06:52:01.801','2026-11-30 06:52:01.801'),(4,'PERSONAL','Previous Employment Documents',NULL,NULL,NULL,0,1,4,'2026-11-30 06:52:01.803','2026-11-30 06:52:01.803'),(5,'EMPLOYMENT','Appointment Letter',NULL,'EMP_APPOINTMENT','Original letter of appointment',0,1,22,'2026-11-30 06:52:01.806','2026-11-30 06:58:17.845'),(6,'EMPLOYMENT','Offer Letter',NULL,'EMP_OFFER','Signed job offer letter',0,1,23,'2026-11-30 06:52:01.809','2026-11-30 06:58:17.848'),(7,'PERSONAL','Joining Documents',NULL,NULL,NULL,0,1,7,'2026-11-30 06:52:01.811','2026-11-30 06:52:01.811'),(8,'PERSONAL','Bank Documents',NULL,NULL,NULL,0,1,8,'2026-11-30 06:52:01.814','2026-11-30 06:52:01.814'),(9,'PERSONAL','Salary Documents',NULL,NULL,NULL,0,1,9,'2026-11-30 06:52:01.818','2026-11-30 06:52:01.818'),(10,'PERSONAL','Other Documents',NULL,NULL,NULL,0,1,10,'2026-11-30 06:52:01.820','2026-11-30 06:52:01.820'),(11,'PERSONAL','Aadhaar Card',NULL,'PERSONAL_AADHAAR','Government issued Aadhaar card copy',1,1,1,'2026-11-30 06:58:17.801','2026-11-30 06:58:17.801'),(12,'PERSONAL','PAN Card',NULL,'PERSONAL_PAN','Income Tax PAN card',1,1,2,'2026-11-30 06:58:17.806','2026-11-30 06:58:17.806'),(13,'PERSONAL','Passport',NULL,'PERSONAL_PASSPORT','Passport bio page copy',0,1,3,'2026-11-30 06:58:17.809','2026-11-30 06:58:17.809'),(14,'PERSONAL','Driving Licence',NULL,'PERSONAL_DL','Motor driving licence',0,1,4,'2026-11-30 06:58:17.811','2026-11-30 06:58:17.811'),(15,'PERSONAL','Voter ID',NULL,'PERSONAL_VOTER_ID','Election Commission voter identity card',0,1,5,'2026-11-30 06:58:17.814','2026-11-30 06:58:17.814'),(16,'PERSONAL','Employee Photograph',NULL,'PERSONAL_PHOTO','Passport size color photograph',1,1,6,'2026-11-30 06:58:17.817','2026-11-30 06:58:17.817'),(17,'PERSONAL','Other Personal Documents',NULL,'PERSONAL_OTHER','Other personal identification records',0,1,8,'2026-11-30 06:58:17.823','2026-11-30 06:58:17.823'),(18,'EDUCATION','10th Certificate',NULL,'EDU_10TH','Secondary school certificate / marks card',1,1,10,'2026-11-30 06:58:17.825','2026-11-30 06:58:17.825'),(19,'EDUCATION','12th Certificate',NULL,'EDU_12TH','Higher secondary / PUC marks card',0,1,11,'2026-11-30 06:58:17.828','2026-11-30 06:58:17.828'),(20,'EDUCATION','Degree Certificate',NULL,'EDU_DEGREE','Bachelor or Master degree certificate',0,1,12,'2026-11-30 06:58:17.831','2026-11-30 06:58:17.831'),(21,'EDUCATION','Diploma Certificate',NULL,'EDU_DIPLOMA','Polytechnic / Vocational diploma certificate',0,1,13,'2026-11-30 06:58:17.833','2026-11-30 06:58:17.833'),(22,'EDUCATION','Technical Certificates',NULL,'EDU_TECH','Textile machinery / IT / Trade certifications',0,1,14,'2026-11-30 06:58:17.836','2026-11-30 06:58:17.836'),(23,'EDUCATION','Other Education Documents',NULL,'EDU_OTHER','Other scholastic or training certificates',0,1,15,'2026-11-30 06:58:17.838','2026-11-30 06:58:17.838'),(24,'EMPLOYMENT','Previous Company Experience Letter',NULL,'EMP_EXP_LETTER','Service / experience certificate from prior employers',0,1,20,'2026-11-30 06:58:17.840','2026-11-30 06:58:17.840'),(25,'EMPLOYMENT','Relieving Letter',NULL,'EMP_RELIEVING','Relieving letter from immediate prior employer',0,1,21,'2026-11-30 06:58:17.843','2026-11-30 06:58:17.843'),(26,'EMPLOYMENT','Salary Certificate',NULL,'EMP_SALARY_CERT','Last drawn payslip or salary certificate',0,1,24,'2026-11-30 06:58:17.850','2026-11-30 06:58:17.850'),(27,'EMPLOYMENT','Previous Employment Records',NULL,'EMP_RECORDS','Other previous company employment documents',0,1,25,'2026-11-30 06:58:17.853','2026-11-30 06:58:17.853'),(28,'PF_ESI','PF Registration Details',NULL,'PF_REG_DETAILS','Provident fund enrollment and declaration form',0,1,30,'2026-11-30 06:58:17.855','2026-11-30 06:58:17.855'),(29,'PF_ESI','UAN Number Document',NULL,'PF_UAN','Universal Account Number card or printout',0,1,31,'2026-11-30 06:58:17.857','2026-11-30 06:58:17.857'),(30,'PF_ESI','PF Member ID',NULL,'PF_MEMBER_ID','EPFO Member ID document',0,1,32,'2026-11-30 06:58:17.860','2026-11-30 06:58:17.860'),(31,'PF_ESI','PF Passbook Statement',NULL,'PF_PASSBOOK_STMT','Latest EPFO passbook / contribution statement',0,1,33,'2026-11-30 06:58:17.862','2026-11-30 06:58:17.862'),(32,'PF_ESI','PF Nomination Form',NULL,'PF_NOMINATION_FORM','Form 2 / e-Nomination filing receipt',0,1,34,'2026-11-30 06:58:17.864','2026-11-30 06:58:17.864'),(33,'PF_ESI','ESI Registration Details',NULL,'ESI_REG_DETAILS','ESIC registration form / Pehchan document',0,1,35,'2026-11-30 06:58:17.867','2026-11-30 06:58:17.867'),(34,'PF_ESI','ESIC Insurance Number Document',NULL,'ESI_INSURANCE_NO','ESI insurance number confirmation sheet',0,1,36,'2026-11-30 06:58:17.869','2026-11-30 06:58:17.869'),(35,'PF_ESI','ESI Card',NULL,'ESI_CARD','ESIC Pehchan smart card copy',0,1,37,'2026-11-30 06:58:17.872','2026-11-30 06:58:17.872'),(36,'PF_ESI','ESI Documents',NULL,'ESI_DOCS','ESI hospital dispensary registration copy',0,1,38,'2026-11-30 06:58:17.874','2026-11-30 06:58:17.874'),(37,'PF_ESI','PF and ESI Supporting Documents',NULL,'PF_ESI_SUPPORTING','Other statutory declaration forms',0,1,39,'2026-11-30 06:58:17.877','2026-11-30 06:58:17.877'),(38,'BANK','Bank Passbook',NULL,'BANK_PASSBOOK','Front page copy of bank passbook with photo and account details',1,1,40,'2026-11-30 06:58:17.879','2026-11-30 06:58:17.879'),(39,'BANK','Bank Account Details',NULL,'BANK_ACCOUNT_DETAILS','Official bank mandate / account confirmation letter',0,1,41,'2026-11-30 06:58:17.881','2026-11-30 06:58:17.881'),(40,'BANK','Cancelled Cheque',NULL,'BANK_CANCELLED_CHEQUE','Personal cancelled cheque leaf showing IFSC and name',0,1,42,'2026-11-30 06:58:17.884','2026-11-30 06:58:17.884'),(41,'BANK','Bank Verification Document',NULL,'BANK_VERIFICATION_DOC','HR bank account verification slip',0,1,43,'2026-11-30 06:58:17.886','2026-11-30 06:58:17.886'),(42,'BANK','IFSC and Branch Details',NULL,'BANK_IFSC_BRANCH','Branch IFSC confirmation letter',0,1,44,'2026-11-30 06:58:17.888','2026-11-30 06:58:17.888'),(43,'BANK','Account Holder Name Proof',NULL,'BANK_ACCOUNT_HOLDER','Proof of exact name match in bank records',0,1,45,'2026-11-30 06:58:17.891','2026-11-30 06:58:17.891'),(44,'BANK','Bank Proof',NULL,'BANK_PROOF','Bank statement / other bank documentation',0,1,46,'2026-11-30 06:58:17.893','2026-11-30 06:58:17.893'),(45,'HR_COMPANY','Job Application',NULL,'HR_JOB_APP','Initial employment job application form',0,1,50,'2026-11-30 06:58:17.895','2026-11-30 06:58:17.895'),(46,'HR_COMPANY','Employee Application Form',NULL,'HR_APP_FORM','Detailed HR on-boarding application',0,1,51,'2026-11-30 06:58:17.898','2026-11-30 06:58:17.898'),(47,'HR_COMPANY','Appointment Order',NULL,'HR_APPT_ORDER','Official company appointment order',0,1,52,'2026-11-30 06:58:17.901','2026-11-30 06:58:17.901'),(48,'HR_COMPANY','Employment Agreement',NULL,'HR_AGREEMENT','Signed employment contract and NDA',0,1,53,'2026-11-30 06:58:17.903','2026-11-30 06:58:17.903'),(49,'HR_COMPANY','Confirmation Letter',NULL,'HR_CONFIRMATION','Probation completion and confirmation letter',0,1,54,'2026-11-30 06:58:17.905','2026-11-30 06:58:17.905'),(50,'HR_COMPANY','Promotion Letter',NULL,'HR_PROMOTION','Internal promotion / increment order',0,1,55,'2026-11-30 06:58:17.909','2026-11-30 06:58:17.909'),(51,'HR_COMPANY','Warning Letter',NULL,'HR_WARNING','Disciplinary warning or show-cause notice',0,1,56,'2026-11-30 06:58:17.911','2026-11-30 06:58:17.911'),(52,'HR_COMPANY','Resignation Letter',NULL,'HR_RESIGNATION','Formal resignation notice submitted by employee',0,1,57,'2026-11-30 06:58:17.914','2026-11-30 06:58:17.914'),(53,'HR_COMPANY','Full and Final Settlement',NULL,'HR_SETTLEMENT','Signed F&F calculation and clearance sheet',0,1,58,'2026-11-30 06:58:17.916','2026-11-30 06:58:17.916'),(54,'HR_COMPANY','Other HR Documents',NULL,'HR_OTHER','Other general HR correspondence',0,1,59,'2026-11-30 06:58:17.919','2026-11-30 06:58:17.919');
/*!40000 ALTER TABLE `document_categories` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `document_verification_history`
--

DROP TABLE IF EXISTS `document_verification_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `document_verification_history` (
  `id` int NOT NULL AUTO_INCREMENT,
  `documentId` int NOT NULL,
  `oldStatus` enum('PENDING','VERIFIED','REJECTED') COLLATE utf8mb4_unicode_ci NOT NULL,
  `newStatus` enum('PENDING','VERIFIED','REJECTED') COLLATE utf8mb4_unicode_ci NOT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `verifiedById` int DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `document_verification_history_documentId_idx` (`documentId`),
  KEY `document_verification_history_createdAt_idx` (`createdAt`),
  KEY `document_verification_history_verifiedById_fkey` (`verifiedById`),
  CONSTRAINT `document_verification_history_documentId_fkey` FOREIGN KEY (`documentId`) REFERENCES `employee_documents` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `document_verification_history_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `document_verification_history`
--

LOCK TABLES `document_verification_history` WRITE;
/*!40000 ALTER TABLE `document_verification_history` DISABLE KEYS */;
/*!40000 ALTER TABLE `document_verification_history` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_activity_logs`
--

DROP TABLE IF EXISTS `employee_activity_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_activity_logs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `actorId` int DEFAULT NULL,
  `action` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `details` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `employee_activity_logs_employeeId_idx` (`employeeId`),
  KEY `employee_activity_logs_actorId_idx` (`actorId`),
  KEY `employee_activity_logs_createdAt_idx` (`createdAt`),
  CONSTRAINT `employee_activity_logs_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_activity_logs_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=29 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_activity_logs`
--

LOCK TABLES `employee_activity_logs` WRITE;
/*!40000 ALTER TABLE `employee_activity_logs` DISABLE KEYS */;
INSERT INTO `employee_activity_logs` VALUES (16,3,1,'EMPLOYEE_CREATED','Created from registration REG-20261130-CF2B72 with employee ID BSC0003','2026-11-30 07:02:37.538'),(17,3,1,'EMPLOYEE_SEARCHED','Employee ID searched','2026-11-30 07:02:38.911'),(18,3,1,'QR_REGENERATED','QR code regenerated','2026-11-30 07:02:38.979'),(19,3,1,'QR_SCANNED','QR code scanned','2026-11-30 07:02:39.018'),(20,3,1,'QR_REVOKED','QR code revoked','2026-11-30 07:02:39.048'),(21,3,1,'QR_REGENERATED','QR code regenerated','2026-11-30 07:02:39.107'),(22,3,1,'PHOTO_UPDATED','Employee photograph replaced','2026-11-30 07:02:39.337'),(23,3,1,'STATUS_CHANGED','ACTIVE → ON_LEAVE — Approved leave','2026-11-30 07:02:39.629'),(24,3,1,'STATUS_CHANGED','ON_LEAVE → ACTIVE','2026-11-30 07:02:39.670'),(25,3,1,'DOCUMENT_UPLOADED','Identity Documents: Aadhaar card (v1)','2026-11-30 07:02:40.070'),(26,3,1,'DOCUMENT_VERIFICATION','Aadhaar card: VERIFIED — Original seen','2026-11-30 07:02:40.741'),(27,3,1,'DOCUMENT_REPLACED','Identity Documents: Aadhaar card (v2)','2026-11-30 07:02:40.832'),(28,3,1,'DOCUMENT_VERIFICATION','Aadhaar card: VERIFIED','2026-11-30 07:42:10.036');
/*!40000 ALTER TABLE `employee_activity_logs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_bank_details`
--

DROP TABLE IF EXISTS `employee_bank_details`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_bank_details` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `bankName` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `accountHolderName` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `accountNumberEncrypted` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `accountNumberMasked` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `ifscCode` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `branchName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `accountType` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SAVINGS',
  `verificationStatus` enum('PENDING','VERIFIED','REJECTED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `verifiedById` int DEFAULT NULL,
  `verifiedAt` datetime(3) DEFAULT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `passbookDocumentId` int DEFAULT NULL,
  `chequeDocumentId` int DEFAULT NULL,
  `isSalaryAccount` tinyint(1) NOT NULL DEFAULT '1',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employee_bank_details_employeeId_key` (`employeeId`),
  KEY `employee_bank_details_verifiedById_fkey` (`verifiedById`),
  CONSTRAINT `employee_bank_details_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `employee_bank_details_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_bank_details`
--

LOCK TABLES `employee_bank_details` WRITE;
/*!40000 ALTER TABLE `employee_bank_details` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_bank_details` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_department_assignments`
--

DROP TABLE IF EXISTS `employee_department_assignments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_department_assignments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `storeId` int DEFAULT NULL,
  `floorId` int DEFAULT NULL,
  `departmentId` int DEFAULT NULL,
  `sectionId` int DEFAULT NULL,
  `subsectionId` int DEFAULT NULL,
  `designationId` int DEFAULT NULL,
  `reportingManagerId` int DEFAULT NULL,
  `effectiveFrom` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employee_department_assignments_employeeId_key` (`employeeId`),
  KEY `employee_department_assignments_departmentId_idx` (`departmentId`),
  KEY `employee_department_assignments_sectionId_idx` (`sectionId`),
  KEY `employee_department_assignments_storeId_idx` (`storeId`),
  CONSTRAINT `employee_department_assignments_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_department_assignments_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_department_assignments`
--

LOCK TABLES `employee_department_assignments` WRITE;
/*!40000 ALTER TABLE `employee_department_assignments` DISABLE KEYS */;
INSERT INTO `employee_department_assignments` VALUES (3,3,1,NULL,3,NULL,NULL,NULL,NULL,'2026-11-30 07:02:37.529','2026-11-30 07:02:37.529','2026-11-30 07:02:37.529');
/*!40000 ALTER TABLE `employee_department_assignments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_documents`
--

DROP TABLE IF EXISTS `employee_documents`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_documents` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `categoryId` int NOT NULL,
  `versionGroupId` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int NOT NULL DEFAULT '1',
  `isCurrent` tinyint(1) NOT NULL DEFAULT '1',
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` text COLLATE utf8mb4_unicode_ci,
  `fileName` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `filePath` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mimeType` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `size` int NOT NULL,
  `verificationStatus` enum('PENDING','VERIFIED','REJECTED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `hrRemarks` text COLLATE utf8mb4_unicode_ci,
  `uploadedById` int DEFAULT NULL,
  `uploadedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `verifiedById` int DEFAULT NULL,
  `verifiedAt` datetime(3) DEFAULT NULL,
  `expiresAt` date DEFAULT NULL,
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employee_documents_versionGroupId_version_key` (`versionGroupId`,`version`),
  KEY `employee_documents_employeeId_idx` (`employeeId`),
  KEY `employee_documents_categoryId_idx` (`categoryId`),
  KEY `employee_documents_verificationStatus_idx` (`verificationStatus`),
  KEY `employee_documents_versionGroupId_idx` (`versionGroupId`),
  KEY `employee_documents_expiresAt_idx` (`expiresAt`),
  KEY `employee_documents_uploadedById_fkey` (`uploadedById`),
  KEY `employee_documents_verifiedById_fkey` (`verifiedById`),
  CONSTRAINT `employee_documents_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `document_categories` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `employee_documents_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `employee_documents_uploadedById_fkey` FOREIGN KEY (`uploadedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_documents_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_documents`
--

LOCK TABLES `employee_documents` WRITE;
/*!40000 ALTER TABLE `employee_documents` DISABLE KEYS */;
INSERT INTO `employee_documents` VALUES (3,3,1,'bfc97c04-9fdd-49fe-817b-4841d0e62753',1,0,'Aadhaar card','Scanned Aadhaar','aadhaar.pdf','documents/employee-3/1796022159999-3a5c419f522bf59f.pdf','application/pdf',64,'VERIFIED','Original seen',1,'2026-11-30 07:02:40.003',1,'2026-11-30 07:02:40.733',NULL,'2026-11-30 07:02:40.822'),(4,3,1,'bfc97c04-9fdd-49fe-817b-4841d0e62753',2,1,'Aadhaar card',NULL,'aadhaar-v2.pdf','documents/employee-3/1796022160819-7ed69c3b31804227.pdf','application/pdf',64,'VERIFIED',NULL,1,'2026-11-30 07:02:40.827',1,'2026-11-30 07:42:09.978',NULL,'2026-11-30 07:42:09.980');
/*!40000 ALTER TABLE `employee_documents` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_esi_details`
--

DROP TABLE IF EXISTS `employee_esi_details`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_esi_details` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `esicNumber` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `registrationDate` date DEFAULT NULL,
  `isEligible` tinyint(1) NOT NULL DEFAULT '1',
  `employeeContributionRate` double NOT NULL DEFAULT '0.75',
  `employerContributionRate` double NOT NULL DEFAULT '3.25',
  `dispensary` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `ipNumber` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `verificationStatus` enum('PENDING','VERIFIED','REJECTED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `verifiedById` int DEFAULT NULL,
  `verifiedAt` datetime(3) DEFAULT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employee_esi_details_employeeId_key` (`employeeId`),
  KEY `employee_esi_details_verifiedById_fkey` (`verifiedById`),
  CONSTRAINT `employee_esi_details_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `employee_esi_details_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_esi_details`
--

LOCK TABLES `employee_esi_details` WRITE;
/*!40000 ALTER TABLE `employee_esi_details` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_esi_details` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_pf_details`
--

DROP TABLE IF EXISTS `employee_pf_details`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_pf_details` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `uanNumber` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `pfMemberId` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `registrationDate` date DEFAULT NULL,
  `employeeContributionRate` double NOT NULL DEFAULT '12',
  `employerContributionRate` double NOT NULL DEFAULT '12',
  `nominationStatus` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `nomineeName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `nomineeRelation` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `nomineeDob` date DEFAULT NULL,
  `nomineePercentage` int DEFAULT '100',
  `verificationStatus` enum('PENDING','VERIFIED','REJECTED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `verifiedById` int DEFAULT NULL,
  `verifiedAt` datetime(3) DEFAULT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employee_pf_details_employeeId_key` (`employeeId`),
  KEY `employee_pf_details_verifiedById_fkey` (`verifiedById`),
  CONSTRAINT `employee_pf_details_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `employee_pf_details_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_pf_details`
--

LOCK TABLES `employee_pf_details` WRITE;
/*!40000 ALTER TABLE `employee_pf_details` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_pf_details` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_photos`
--

DROP TABLE IF EXISTS `employee_photos`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_photos` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `filePath` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mimeType` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `size` int NOT NULL,
  `isPrimary` tinyint(1) NOT NULL DEFAULT '1',
  `uploadedById` int DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `employee_photos_employeeId_idx` (`employeeId`),
  KEY `employee_photos_isPrimary_idx` (`isPrimary`),
  KEY `employee_photos_uploadedById_fkey` (`uploadedById`),
  CONSTRAINT `employee_photos_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `employee_photos_uploadedById_fkey` FOREIGN KEY (`uploadedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_photos`
--

LOCK TABLES `employee_photos` WRITE;
/*!40000 ALTER TABLE `employee_photos` DISABLE KEYS */;
INSERT INTO `employee_photos` VALUES (4,3,'photos/registrations/1796022157210-59a839d801bb9f15.png','image/png',0,0,1,'2026-11-30 07:02:37.527'),(5,3,'photos/employees/3/1796022159321-69ae0bbf4b9b401e.png','image/png',70,1,1,'2026-11-30 07:02:39.324');
/*!40000 ALTER TABLE `employee_photos` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_qr_tokens`
--

DROP TABLE IF EXISTS `employee_qr_tokens`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_qr_tokens` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `token` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `createdById` int DEFAULT NULL,
  `revokedAt` datetime(3) DEFAULT NULL,
  `lastScannedAt` datetime(3) DEFAULT NULL,
  `scanCount` int NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employee_qr_tokens_token_key` (`token`),
  KEY `employee_qr_tokens_employeeId_idx` (`employeeId`),
  KEY `employee_qr_tokens_isActive_idx` (`isActive`),
  KEY `employee_qr_tokens_token_idx` (`token`),
  KEY `employee_qr_tokens_createdById_fkey` (`createdById`),
  CONSTRAINT `employee_qr_tokens_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_qr_tokens_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_qr_tokens`
--

LOCK TABLES `employee_qr_tokens` WRITE;
/*!40000 ALTER TABLE `employee_qr_tokens` DISABLE KEYS */;
INSERT INTO `employee_qr_tokens` VALUES (5,3,'_U-UVjlNq-4VeVsFMNIVLpmU3_AJhV3Q',0,1,'2026-11-30 07:02:38.971',NULL,0,'2026-11-30 07:02:37.532','2026-11-30 07:02:38.972'),(6,3,'Kwdw0_PevVwBC6eSVdLNf__3v2pjEeqI',0,1,'2026-11-30 07:02:39.043','2026-11-30 07:02:39.012',0,'2026-11-30 07:02:38.975','2026-11-30 07:02:39.044'),(7,3,'82qVzHjvQUB-R_A0y0skPDxQxw7RlI0f',0,1,'2026-11-30 07:05:17.751',NULL,0,'2026-11-30 07:02:39.105','2026-11-30 07:05:17.753'),(9,3,'0vLPQl42G7EKwfILl3K85nyKDXz870g7',1,1,NULL,NULL,0,'2026-11-30 07:05:17.762','2026-11-30 07:05:17.762');
/*!40000 ALTER TABLE `employee_qr_tokens` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_registrations`
--

DROP TABLE IF EXISTS `employee_registrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_registrations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `referenceNo` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fullName` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fatherName` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `motherName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `dateOfBirth` date DEFAULT NULL,
  `gender` enum('MALE','FEMALE','OTHER') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `altMobile` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bloodGroup` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `maritalStatus` enum('SINGLE','MARRIED','DIVORCED','WIDOWED') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `currentAddress` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `permanentAddress` text COLLATE utf8mb4_unicode_ci,
  `state` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `district` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `pincode` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `photoPath` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentHouse` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentStreet` varchar(180) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentArea` varchar(180) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentVillage` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentCity` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentDistrict` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentState` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentPincode` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentCountry` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentLatitude` double DEFAULT NULL,
  `presentLongitude` double DEFAULT NULL,
  `presentPlaceId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sameAsPermanent` tinyint(1) NOT NULL DEFAULT '0',
  `permanentHouse` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentStreet` varchar(180) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentArea` varchar(180) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentVillage` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentCity` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentDistrict` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentState` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentPincode` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentCountry` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentLatitude` double DEFAULT NULL,
  `permanentLongitude` double DEFAULT NULL,
  `permanentPlaceId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `departmentId` int DEFAULT NULL,
  `sectionId` int DEFAULT NULL,
  `subsectionId` int DEFAULT NULL,
  `floorId` int DEFAULT NULL,
  `designationId` int DEFAULT NULL,
  `locationId` int DEFAULT NULL,
  `employmentTypeId` int DEFAULT NULL,
  `reportingManagerId` int DEFAULT NULL,
  `joiningDate` date DEFAULT NULL,
  `assignedFloor` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `requestedEmployeeCode` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `highestQualification` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `educationDetails` text COLLATE utf8mb4_unicode_ci,
  `previousCompany` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `previousExperience` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `totalExperience` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `skills` text COLLATE utf8mb4_unicode_ci,
  `emergencyContactName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `emergencyContactPhone` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `emergencyContactRelation` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bankName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `accountHolderName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `accountNumber` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `ifscCode` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `branch` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `aadhaarNumber` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `panNumber` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `statusCode` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `hrRemarks` text COLLATE utf8mb4_unicode_ci,
  `submittedIp` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reviewedById` int DEFAULT NULL,
  `reviewedAt` datetime(3) DEFAULT NULL,
  `approvedEmployeeId` int DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  `certifications` text COLLATE utf8mb4_unicode_ci,
  `otherInformation` text COLLATE utf8mb4_unicode_ci,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employee_registrations_referenceNo_key` (`referenceNo`),
  UNIQUE KEY `employee_registrations_approvedEmployeeId_key` (`approvedEmployeeId`),
  KEY `employee_registrations_statusCode_idx` (`statusCode`),
  KEY `employee_registrations_mobile_idx` (`mobile`),
  KEY `employee_registrations_email_idx` (`email`),
  KEY `employee_registrations_createdAt_idx` (`createdAt`),
  KEY `employee_registrations_locationId_idx` (`locationId`),
  KEY `employee_registrations_referenceNo_idx` (`referenceNo`),
  KEY `employee_registrations_departmentId_fkey` (`departmentId`),
  KEY `employee_registrations_sectionId_fkey` (`sectionId`),
  KEY `employee_registrations_subsectionId_fkey` (`subsectionId`),
  KEY `employee_registrations_floorId_fkey` (`floorId`),
  KEY `employee_registrations_designationId_fkey` (`designationId`),
  KEY `employee_registrations_employmentTypeId_fkey` (`employmentTypeId`),
  KEY `employee_registrations_reportingManagerId_fkey` (`reportingManagerId`),
  KEY `employee_registrations_reviewedById_fkey` (`reviewedById`),
  CONSTRAINT `employee_registrations_approvedEmployeeId_fkey` FOREIGN KEY (`approvedEmployeeId`) REFERENCES `employees` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_designationId_fkey` FOREIGN KEY (`designationId`) REFERENCES `designations` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_employmentTypeId_fkey` FOREIGN KEY (`employmentTypeId`) REFERENCES `employment_types` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_floorId_fkey` FOREIGN KEY (`floorId`) REFERENCES `floors` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_reportingManagerId_fkey` FOREIGN KEY (`reportingManagerId`) REFERENCES `reporting_managers` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_sectionId_fkey` FOREIGN KEY (`sectionId`) REFERENCES `employee_sections` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_statusCode_fkey` FOREIGN KEY (`statusCode`) REFERENCES `registration_statuses` (`code`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `employee_registrations_subsectionId_fkey` FOREIGN KEY (`subsectionId`) REFERENCES `subsections` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_registrations`
--

LOCK TABLES `employee_registrations` WRITE;
/*!40000 ALTER TABLE `employee_registrations` DISABLE KEYS */;
INSERT INTO `employee_registrations` VALUES (5,'REG-20261130-6F47FA','gaganc b','chandrappa',NULL,'2026-11-30','MALE','9874563210',NULL,NULL,'O+','SINGLE','qwewewq, qwewqeewqwq, weqwqeweweq, wqeewq','qwewewq, qwewqeewqwq, weqwqeweweq, wqeewq',NULL,'wqeewq',NULL,'photos/registrations/1796024271104-4f7967da76530b7c.png','qwewewq','qwewqeewqwq','weqwqeweweq',NULL,NULL,'wqeewq',NULL,NULL,NULL,NULL,NULL,NULL,1,'qwewewq','qwewqeewqwq','weqwqeweweq',NULL,NULL,'wqeewq',NULL,NULL,NULL,NULL,NULL,NULL,1,3,NULL,NULL,4,2,1,3,'2026-11-30',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'PENDING',NULL,'::1',NULL,NULL,NULL,'2026-11-30 07:37:51.122','2026-11-30 07:37:51.122',NULL,NULL);
/*!40000 ALTER TABLE `employee_registrations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_sections`
--

DROP TABLE IF EXISTS `employee_sections`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_sections` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `departmentId` int DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employee_sections_name_departmentId_key` (`name`,`departmentId`),
  KEY `employee_sections_departmentId_idx` (`departmentId`),
  KEY `employee_sections_isActive_idx` (`isActive`),
  CONSTRAINT `employee_sections_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=56 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_sections`
--

LOCK TABLES `employee_sections` WRITE;
/*!40000 ALTER TABLE `employee_sections` DISABLE KEYS */;
INSERT INTO `employee_sections` VALUES (1,'Showroom Floor',NULL,1,1,0,'2026-11-30 06:52:00.196','2026-11-30 06:52:00.196'),(2,'Counter Sales',NULL,1,1,0,'2026-11-30 06:52:00.200','2026-11-30 06:52:00.200'),(3,'Customer Service',NULL,1,1,0,'2026-11-30 06:52:00.204','2026-11-30 06:52:00.204'),(4,'Billing',NULL,2,1,0,'2026-11-30 06:52:00.212','2026-11-30 06:52:00.212'),(5,'Audit',NULL,2,1,0,'2026-11-30 06:52:00.216','2026-11-30 06:52:00.216'),(6,'Payroll',NULL,2,1,0,'2026-11-30 06:52:00.219','2026-11-30 06:52:00.219'),(7,'Recruitment',NULL,3,1,0,'2026-11-30 06:52:00.227','2026-11-30 06:52:00.227'),(8,'Administration',NULL,3,1,0,'2026-11-30 06:52:00.230','2026-11-30 06:52:00.230'),(9,'Inward',NULL,4,1,0,'2026-11-30 06:52:00.236','2026-11-30 06:52:00.236'),(10,'Outward',NULL,4,1,0,'2026-11-30 06:52:00.240','2026-11-30 06:52:00.240'),(11,'Inventory',NULL,4,1,0,'2026-11-30 06:52:00.243','2026-11-30 06:52:00.243'),(12,'Stitching',NULL,5,1,0,'2026-11-30 06:52:00.249','2026-11-30 06:52:00.249'),(13,'Alteration',NULL,5,1,0,'2026-11-30 06:52:00.254','2026-11-30 06:52:00.254'),(14,'Quality Check',NULL,5,1,0,'2026-11-30 06:52:00.258','2026-11-30 06:52:00.258'),(15,'Support',NULL,6,1,0,'2026-11-30 06:52:00.264','2026-11-30 06:52:00.264'),(16,'Systems',NULL,6,1,0,'2026-11-30 06:52:00.268','2026-11-30 06:52:00.268'),(17,'Day Shift',NULL,7,1,0,'2026-11-30 06:52:00.275','2026-11-30 06:52:00.275'),(18,'Night Shift',NULL,7,1,0,'2026-11-30 06:52:00.279','2026-11-30 06:52:00.279'),(19,'Showroom',NULL,8,1,0,'2026-11-30 06:52:00.290','2026-11-30 06:52:00.290'),(20,'Store',NULL,8,1,0,'2026-11-30 06:52:00.295','2026-11-30 06:52:00.295'),(21,'Saree Collection','ಸೀರೆ ಸಂಗ್ರಹ',9,1,1,'2026-11-30 06:52:00.312','2026-11-30 06:52:00.312'),(22,'Formal Wear','ಔಪಚಾರಿಕ ಉಡುಪು',10,1,1,'2026-11-30 06:52:00.341','2026-11-30 06:52:00.341'),(23,'Casual Wear','ಸಾಂದರ್ಭಿಕ ಉಡುಪು',10,1,2,'2026-11-30 06:52:00.362','2026-11-30 06:52:00.362'),(24,'Ethnic Wear','ಸಾಂಪ್ರದಾಯಿಕ ಉಡುಪು',10,1,3,'2026-11-30 06:52:00.380','2026-11-30 06:52:00.380'),(25,'Ethnic Wear','ಸಾಂಪ್ರದಾಯಿಕ ಉಡುಪು',11,1,1,'2026-11-30 06:52:00.399','2026-11-30 06:52:00.399'),(26,'Western Wear','ಪಾಶ್ಚಾತ್ಯ ಉಡುಪು',11,1,2,'2026-11-30 06:52:00.418','2026-11-30 06:52:00.418'),(27,'Boys\' Wear','ಹುಡುಗರ ಉಡುಪು',12,1,1,'2026-11-30 06:52:00.440','2026-11-30 06:52:00.440'),(28,'Girls\' Wear','ಹುಡುಗಿಯರ ಉಡುಪು',12,1,2,'2026-11-30 06:52:00.456','2026-11-30 06:52:00.456'),(29,'Infant Wear','ಶಿಶು ಉಡುಪು',12,1,3,'2026-11-30 06:52:00.480','2026-11-30 06:52:00.480'),(30,'Makeup','ಮೇಕ್ಅಪ್',13,1,1,'2026-11-30 06:52:00.495','2026-11-30 06:52:00.495'),(31,'Personal Care','ವೈಯಕ್ತಿಕ ಆರೈಕೆ',13,1,2,'2026-11-30 06:52:00.511','2026-11-30 06:52:00.511'),(32,'Fashion Accessories','ಫ್ಯಾಷನ್ ಪರಿಕರಗಳು',14,1,1,'2026-11-30 06:52:00.528','2026-11-30 06:52:00.528'),(33,'Footwear Collection','ಪಾದರಕ್ಷೆ ಸಂಗ್ರಹ',15,1,1,'2026-11-30 06:52:00.551','2026-11-30 06:52:00.551'),(34,'Household Textiles','ಮನೆ ಬಟ್ಟೆಗಳು',16,1,1,'2026-11-30 06:52:00.568','2026-11-30 06:52:00.568'),(35,'Textile Materials','ಬಟ್ಟೆ ವಸ್ತುಗಳು',17,1,1,'2026-11-30 06:52:00.588','2026-11-30 06:52:00.588'),(36,'Innerwear Collection','ಒಳ ಉಡುಪು ಸಂಗ್ರಹ',18,1,1,'2026-11-30 06:52:00.608','2026-11-30 06:52:00.608'),(37,'Billing Counter','ಬಿಲ್ಲಿಂಗ್ ಕೌಂಟರ್',19,1,1,'2026-11-30 06:52:00.634','2026-11-30 06:52:00.634'),(38,'Stock Management','ದಾಸ್ತಾನು ನಿರ್ವಹಣೆ',20,1,1,'2026-11-30 06:52:00.653','2026-11-30 06:52:00.653'),(39,'Display Management','ಪ್ರದರ್ಶನ ನಿರ್ವಹಣೆ',21,1,1,'2026-11-30 06:52:00.672','2026-11-30 06:52:00.672'),(40,'Employee Management','ನೌಕರ ನಿರ್ವಹಣೆ',22,1,1,'2026-11-30 06:52:00.695','2026-11-30 06:52:00.695'),(41,'Payroll Management','ಪೇರೋಲ್ ನಿರ್ವಹಣೆ',23,1,1,'2026-11-30 06:52:00.717','2026-11-30 06:52:00.717'),(42,'Finance','ಹಣಕಾಸು',2,1,1,'2026-11-30 06:52:00.752','2026-11-30 06:52:00.752'),(43,'Customer Support','ಗ್ರಾಹಕ ಬೆಂಬಲ',24,1,1,'2026-11-30 06:52:00.768','2026-11-30 06:52:00.768'),(44,'Store Security','ಅಂಗಡಿ ಭದ್ರತೆ',7,1,1,'2026-11-30 06:52:00.789','2026-11-30 06:52:00.789'),(45,'Facility Management','ಸೌಲಭ್ಯ ನಿರ್ವಹಣೆ',8,1,1,'2026-11-30 06:52:00.807','2026-11-30 06:52:00.807'),(46,'Store Operations','ಅಂಗಡಿ ಕಾರ್ಯಾಚರಣೆ',25,1,1,'2026-11-30 06:52:00.820','2026-11-30 06:52:00.820'),(47,'Technical Support','ತಾಂತ್ರಿಕ ಬೆಂಬಲ',6,1,1,'2026-11-30 06:52:00.836','2026-11-30 06:52:00.836'),(48,'Promotions','ಪ್ರಚಾರಗಳು',26,1,1,'2026-11-30 06:52:00.852','2026-11-30 06:52:00.852'),(49,'Online Sales','ಆನ್‌ಲೈನ್ ಮಾರಾಟ',27,1,1,'2026-11-30 06:52:00.870','2026-11-30 06:52:00.870'),(53,'QA Section',NULL,30,1,0,'2026-12-01 19:10:24.670','2026-12-01 13:40:24.669'),(55,'QA Section Two',NULL,31,1,0,'2026-12-01 19:10:24.814','2026-12-01 13:40:24.813');
/*!40000 ALTER TABLE `employee_sections` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_statuses`
--

DROP TABLE IF EXISTS `employee_statuses`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_statuses` (
  `code` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `color` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_statuses`
--

LOCK TABLES `employee_statuses` WRITE;
/*!40000 ALTER TABLE `employee_statuses` DISABLE KEYS */;
INSERT INTO `employee_statuses` VALUES ('ACTIVE','Active',NULL,NULL,1,1),('INACTIVE','Inactive',NULL,NULL,1,2),('ON_LEAVE','On Leave',NULL,NULL,1,3),('RESIGNED','Resigned',NULL,NULL,1,4),('TERMINATED','Terminated',NULL,NULL,1,5);
/*!40000 ALTER TABLE `employee_statuses` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employees`
--

DROP TABLE IF EXISTS `employees`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employees` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeCode` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fullName` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fatherName` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `motherName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `dateOfBirth` date DEFAULT NULL,
  `gender` enum('MALE','FEMALE','OTHER') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `altMobile` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bloodGroup` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `maritalStatus` enum('SINGLE','MARRIED','DIVORCED','WIDOWED') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `currentAddress` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `permanentAddress` text COLLATE utf8mb4_unicode_ci,
  `state` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `district` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `pincode` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `photoPath` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentHouse` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentStreet` varchar(180) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentArea` varchar(180) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentVillage` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentCity` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentDistrict` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentState` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentPincode` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentCountry` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `presentLatitude` double DEFAULT NULL,
  `presentLongitude` double DEFAULT NULL,
  `presentPlaceId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sameAsPermanent` tinyint(1) NOT NULL DEFAULT '0',
  `permanentHouse` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentStreet` varchar(180) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentArea` varchar(180) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentVillage` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentCity` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentDistrict` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentState` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentPincode` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentCountry` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `permanentLatitude` double DEFAULT NULL,
  `permanentLongitude` double DEFAULT NULL,
  `permanentPlaceId` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `statusCode` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `departmentId` int DEFAULT NULL,
  `sectionId` int DEFAULT NULL,
  `subsectionId` int DEFAULT NULL,
  `floorId` int DEFAULT NULL,
  `designationId` int DEFAULT NULL,
  `locationId` int DEFAULT NULL,
  `employmentTypeId` int DEFAULT NULL,
  `reportingManagerId` int DEFAULT NULL,
  `joiningDate` date DEFAULT NULL,
  `assignedFloor` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `highestQualification` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `educationDetails` text COLLATE utf8mb4_unicode_ci,
  `previousCompany` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `previousExperience` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `totalExperience` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `skills` text COLLATE utf8mb4_unicode_ci,
  `emergencyContactName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `emergencyContactPhone` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `emergencyContactRelation` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bankName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `accountHolderName` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `accountNumberEnc` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `ifscCode` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `branch` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `aadhaarEnc` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `panEnc` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `uanNumber` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `pfMemberId` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `esicNumber` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `registrationId` int DEFAULT NULL,
  `createdById` int DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  `certifications` text COLLATE utf8mb4_unicode_ci,
  `otherInformation` text COLLATE utf8mb4_unicode_ci,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employees_employeeCode_key` (`employeeCode`),
  UNIQUE KEY `employees_registrationId_key` (`registrationId`),
  KEY `employees_statusCode_idx` (`statusCode`),
  KEY `employees_departmentId_idx` (`departmentId`),
  KEY `employees_locationId_idx` (`locationId`),
  KEY `employees_sectionId_idx` (`sectionId`),
  KEY `employees_subsectionId_idx` (`subsectionId`),
  KEY `employees_floorId_idx` (`floorId`),
  KEY `employees_fullName_idx` (`fullName`),
  KEY `employees_mobile_idx` (`mobile`),
  KEY `employees_email_idx` (`email`),
  KEY `employees_employeeCode_idx` (`employeeCode`),
  KEY `employees_joiningDate_idx` (`joiningDate`),
  KEY `employees_createdAt_idx` (`createdAt`),
  KEY `employees_designationId_fkey` (`designationId`),
  KEY `employees_employmentTypeId_fkey` (`employmentTypeId`),
  KEY `employees_reportingManagerId_fkey` (`reportingManagerId`),
  KEY `employees_createdById_fkey` (`createdById`),
  KEY `employees_dateOfBirth_idx` (`dateOfBirth`),
  CONSTRAINT `employees_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employees_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employees_designationId_fkey` FOREIGN KEY (`designationId`) REFERENCES `designations` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employees_employmentTypeId_fkey` FOREIGN KEY (`employmentTypeId`) REFERENCES `employment_types` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employees_floorId_fkey` FOREIGN KEY (`floorId`) REFERENCES `floors` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employees_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employees_reportingManagerId_fkey` FOREIGN KEY (`reportingManagerId`) REFERENCES `reporting_managers` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employees_sectionId_fkey` FOREIGN KEY (`sectionId`) REFERENCES `employee_sections` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `employees_statusCode_fkey` FOREIGN KEY (`statusCode`) REFERENCES `employee_statuses` (`code`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `employees_subsectionId_fkey` FOREIGN KEY (`subsectionId`) REFERENCES `subsections` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employees`
--

LOCK TABLES `employees` WRITE;
/*!40000 ALTER TABLE `employees` DISABLE KEYS */;
INSERT INTO `employees` VALUES (3,'BSC0003','Test Employee','Test Father',NULL,NULL,NULL,'9022154852',NULL,NULL,NULL,NULL,'12 Test Street, Belagavi',NULL,'Karnataka','Belagavi','590001','photos/employees/3/1796022159321-69ae0bbf4b9b401e.png',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'ACTIVE',3,NULL,NULL,NULL,NULL,1,NULL,NULL,'2026-11-30',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'State Bank of India',NULL,'v1:PvBqX6j9-QGmCtfM:bxQDHRT4kPOPoTgNOdFKFw:5KG1r1GcleJ_RaqJ','SBIN0001234',NULL,'v1:JYJhPnc72eOaxa5t:MhurJ5YVtlruImNFABy6mw:6iPPwynfn6Tf4Y-Q','v1:J7_wDCwmIbVcR54Z:MVYKjproMZTvxlISm1Yu8g:3kXtrLHlZLK-ZQ',NULL,NULL,NULL,NULL,1,'2026-11-30 07:02:37.522','2026-11-30 07:02:39.660',NULL,NULL);
/*!40000 ALTER TABLE `employees` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employment_types`
--

DROP TABLE IF EXISTS `employment_types`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employment_types` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `code` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employment_types_name_key` (`name`),
  UNIQUE KEY `employment_types_code_key` (`code`),
  KEY `employment_types_isActive_idx` (`isActive`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employment_types`
--

LOCK TABLES `employment_types` WRITE;
/*!40000 ALTER TABLE `employment_types` DISABLE KEYS */;
INSERT INTO `employment_types` VALUES (1,'Permanent',NULL,NULL,1,0,'2026-11-30 06:52:01.743','2026-11-30 06:52:01.743'),(2,'Probation',NULL,NULL,1,0,'2026-11-30 06:52:01.747','2026-11-30 06:52:01.747'),(3,'Contract',NULL,NULL,1,0,'2026-11-30 06:52:01.751','2026-11-30 06:52:01.751'),(4,'Part Time',NULL,NULL,1,0,'2026-11-30 06:52:01.754','2026-11-30 06:52:01.754'),(5,'Trainee',NULL,NULL,1,0,'2026-11-30 06:52:01.759','2026-11-30 06:52:01.759');
/*!40000 ALTER TABLE `employment_types` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `floors`
--

DROP TABLE IF EXISTS `floors`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `floors` (
  `id` int NOT NULL AUTO_INCREMENT,
  `locationId` int NOT NULL,
  `name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sortOrder` int NOT NULL DEFAULT '0',
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `floors_locationId_name_key` (`locationId`,`name`),
  KEY `floors_locationId_idx` (`locationId`),
  KEY `floors_isActive_idx` (`isActive`),
  CONSTRAINT `floors_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `floors`
--

LOCK TABLES `floors` WRITE;
/*!40000 ALTER TABLE `floors` DISABLE KEYS */;
/*!40000 ALTER TABLE `floors` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `id_sequences`
--

DROP TABLE IF EXISTS `id_sequences`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `id_sequences` (
  `name` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value` int NOT NULL DEFAULT '0',
  `prefix` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `padding` int NOT NULL DEFAULT '4',
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `id_sequences`
--

LOCK TABLES `id_sequences` WRITE;
/*!40000 ALTER TABLE `id_sequences` DISABLE KEYS */;
INSERT INTO `id_sequences` VALUES ('employee',3,NULL,4,'2026-11-30 07:02:37.520');
/*!40000 ALTER TABLE `id_sequences` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `job_applications`
--

DROP TABLE IF EXISTS `job_applications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `job_applications` (
  `id` int NOT NULL AUTO_INCREMENT,
  `applicationNo` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fullName` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mobile` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `dateOfBirth` date DEFAULT NULL,
  `gender` enum('MALE','FEMALE','OTHER') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `address` text COLLATE utf8mb4_unicode_ci,
  `city` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `state` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `pincode` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `highestQualification` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `educationDetails` text COLLATE utf8mb4_unicode_ci,
  `totalExperience` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `previousCompany` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `previousDesignation` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `previousSalary` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `expectedSalary` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `applyingPosition` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `preferredLocationId` int DEFAULT NULL,
  `resumePath` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `photoPath` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('NEW','UNDER_REVIEW','SHORTLISTED','INTERVIEW_SCHEDULED','SELECTED','REJECTED','ON_HOLD','JOINED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NEW',
  `interviewDate` datetime(3) DEFAULT NULL,
  `interviewNotes` text COLLATE utf8mb4_unicode_ci,
  `selectionRemarks` text COLLATE utf8mb4_unicode_ci,
  `convertedEmployeeId` int DEFAULT NULL,
  `convertedAt` datetime(3) DEFAULT NULL,
  `convertedById` int DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `job_applications_applicationNo_key` (`applicationNo`),
  UNIQUE KEY `job_applications_convertedEmployeeId_key` (`convertedEmployeeId`),
  KEY `job_applications_status_idx` (`status`),
  KEY `job_applications_mobile_idx` (`mobile`),
  KEY `job_applications_email_idx` (`email`),
  KEY `job_applications_createdAt_idx` (`createdAt`),
  KEY `job_applications_preferredLocationId_fkey` (`preferredLocationId`),
  KEY `job_applications_convertedById_fkey` (`convertedById`),
  CONSTRAINT `job_applications_convertedById_fkey` FOREIGN KEY (`convertedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `job_applications_convertedEmployeeId_fkey` FOREIGN KEY (`convertedEmployeeId`) REFERENCES `employees` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `job_applications_preferredLocationId_fkey` FOREIGN KEY (`preferredLocationId`) REFERENCES `locations` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `job_applications`
--

LOCK TABLES `job_applications` WRITE;
/*!40000 ALTER TABLE `job_applications` DISABLE KEYS */;
/*!40000 ALTER TABLE `job_applications` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `leave_balances`
--

DROP TABLE IF EXISTS `leave_balances`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leave_balances` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `leaveTypeId` int NOT NULL,
  `year` int NOT NULL,
  `totalAllocated` double NOT NULL DEFAULT '0',
  `used` double NOT NULL DEFAULT '0',
  `carriedForward` double NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `leave_balances_employeeId_leaveTypeId_year_key` (`employeeId`,`leaveTypeId`,`year`),
  KEY `leave_balances_employeeId_idx` (`employeeId`),
  KEY `leave_balances_year_idx` (`year`),
  KEY `leave_balances_leaveTypeId_fkey` (`leaveTypeId`),
  CONSTRAINT `leave_balances_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `leave_balances_leaveTypeId_fkey` FOREIGN KEY (`leaveTypeId`) REFERENCES `leave_types` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leave_balances`
--

LOCK TABLES `leave_balances` WRITE;
/*!40000 ALTER TABLE `leave_balances` DISABLE KEYS */;
/*!40000 ALTER TABLE `leave_balances` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `leave_requests`
--

DROP TABLE IF EXISTS `leave_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leave_requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `employeeId` int NOT NULL,
  `leaveTypeId` int NOT NULL,
  `startDate` date NOT NULL,
  `endDate` date NOT NULL,
  `totalDays` double NOT NULL,
  `reason` text COLLATE utf8mb4_unicode_ci,
  `status` enum('PENDING','APPROVED','REJECTED','CANCELLED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `appliedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `approvedById` int DEFAULT NULL,
  `approvedAt` datetime(3) DEFAULT NULL,
  `rejectionReason` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `leave_requests_employeeId_startDate_endDate_idx` (`employeeId`,`startDate`,`endDate`),
  KEY `leave_requests_status_idx` (`status`),
  KEY `leave_requests_approvedById_idx` (`approvedById`),
  KEY `leave_requests_leaveTypeId_fkey` (`leaveTypeId`),
  CONSTRAINT `leave_requests_approvedById_fkey` FOREIGN KEY (`approvedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `leave_requests_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `leave_requests_leaveTypeId_fkey` FOREIGN KEY (`leaveTypeId`) REFERENCES `leave_types` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leave_requests`
--

LOCK TABLES `leave_requests` WRITE;
/*!40000 ALTER TABLE `leave_requests` DISABLE KEYS */;
/*!40000 ALTER TABLE `leave_requests` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `leave_types`
--

DROP TABLE IF EXISTS `leave_types`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leave_types` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `code` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `color` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `leave_types_name_key` (`name`),
  UNIQUE KEY `leave_types_code_key` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leave_types`
--

LOCK TABLES `leave_types` WRITE;
/*!40000 ALTER TABLE `leave_types` DISABLE KEYS */;
/*!40000 ALTER TABLE `leave_types` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `loan_allocations`
--

DROP TABLE IF EXISTS `loan_allocations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `loan_allocations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `repaymentId` int NOT NULL,
  `installmentId` int NOT NULL,
  `principal` bigint NOT NULL,
  `interest` bigint NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `loan_allocations_repaymentId_installmentId_key` (`repaymentId`,`installmentId`),
  KEY `loan_allocations_installmentId_fkey` (`installmentId`),
  CONSTRAINT `loan_allocations_installmentId_fkey` FOREIGN KEY (`installmentId`) REFERENCES `loan_installments` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `loan_allocations_repaymentId_fkey` FOREIGN KEY (`repaymentId`) REFERENCES `loan_repayments` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `loan_allocations`
--

LOCK TABLES `loan_allocations` WRITE;
/*!40000 ALTER TABLE `loan_allocations` DISABLE KEYS */;
/*!40000 ALTER TABLE `loan_allocations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `loan_audit_events`
--

DROP TABLE IF EXISTS `loan_audit_events`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `loan_audit_events` (
  `id` int NOT NULL AUTO_INCREMENT,
  `loanId` int NOT NULL,
  `actorId` int NOT NULL,
  `action` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `details` json NOT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `loan_audit_events_loanId_createdAt_idx` (`loanId`,`createdAt`),
  CONSTRAINT `loan_audit_events_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `loan_audit_events`
--

LOCK TABLES `loan_audit_events` WRITE;
/*!40000 ALTER TABLE `loan_audit_events` DISABLE KEYS */;
/*!40000 ALTER TABLE `loan_audit_events` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `loan_document_versions`
--

DROP TABLE IF EXISTS `loan_document_versions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `loan_document_versions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `documentId` int NOT NULL,
  `version` int NOT NULL,
  `path` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mimeType` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `size` int NOT NULL,
  `uploadedById` int NOT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `loan_document_versions_documentId_version_key` (`documentId`,`version`),
  CONSTRAINT `loan_document_versions_documentId_fkey` FOREIGN KEY (`documentId`) REFERENCES `loan_documents` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `loan_document_versions`
--

LOCK TABLES `loan_document_versions` WRITE;
/*!40000 ALTER TABLE `loan_document_versions` DISABLE KEYS */;
/*!40000 ALTER TABLE `loan_document_versions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `loan_documents`
--

DROP TABLE IF EXISTS `loan_documents`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `loan_documents` (
  `id` int NOT NULL AUTO_INCREMENT,
  `loanId` int NOT NULL,
  `category` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `deletedAt` datetime(3) DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `loan_documents_loanId_status_idx` (`loanId`,`status`),
  CONSTRAINT `loan_documents_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `loan_documents`
--

LOCK TABLES `loan_documents` WRITE;
/*!40000 ALTER TABLE `loan_documents` DISABLE KEYS */;
/*!40000 ALTER TABLE `loan_documents` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `loan_installments`
--

DROP TABLE IF EXISTS `loan_installments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `loan_installments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `loanId` int NOT NULL,
  `number` int NOT NULL,
  `dueDate` date NOT NULL,
  `principal` bigint NOT NULL,
  `interest` bigint NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `loan_installments_loanId_number_key` (`loanId`,`number`),
  KEY `loan_installments_dueDate_idx` (`dueDate`),
  CONSTRAINT `loan_installments_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `loan_installments`
--

LOCK TABLES `loan_installments` WRITE;
/*!40000 ALTER TABLE `loan_installments` DISABLE KEYS */;
/*!40000 ALTER TABLE `loan_installments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `loan_repayments`
--

DROP TABLE IF EXISTS `loan_repayments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `loan_repayments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `loanId` int NOT NULL,
  `amount` bigint NOT NULL,
  `paymentDate` date NOT NULL,
  `reference` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `createdById` int NOT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `reversedAt` datetime(3) DEFAULT NULL,
  `reversedById` int DEFAULT NULL,
  `reversalReason` text COLLATE utf8mb4_unicode_ci,
  PRIMARY KEY (`id`),
  UNIQUE KEY `loan_repayments_loanId_reference_key` (`loanId`,`reference`),
  KEY `loan_repayments_paymentDate_idx` (`paymentDate`),
  CONSTRAINT `loan_repayments_loanId_fkey` FOREIGN KEY (`loanId`) REFERENCES `loans` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `loan_repayments`
--

LOCK TABLES `loan_repayments` WRITE;
/*!40000 ALTER TABLE `loan_repayments` DISABLE KEYS */;
/*!40000 ALTER TABLE `loan_repayments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `loans`
--

DROP TABLE IF EXISTS `loans`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `loans` (
  `id` int NOT NULL AUTO_INCREMENT,
  `reference` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeId` int NOT NULL,
  `category` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `purpose` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `principal` bigint NOT NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `applicationDate` date NOT NULL,
  `disbursementDate` date DEFAULT NULL,
  `firstRepaymentDate` date NOT NULL,
  `tenure` int NOT NULL,
  `monthlyInstallment` bigint NOT NULL,
  `createdById` int NOT NULL,
  `approvedById` int DEFAULT NULL,
  `approvedAt` datetime(3) DEFAULT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `loans_reference_key` (`reference`),
  KEY `loans_employeeId_status_idx` (`employeeId`,`status`),
  KEY `loans_disbursementDate_idx` (`disbursementDate`),
  CONSTRAINT `loans_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `loans`
--

LOCK TABLES `loans` WRITE;
/*!40000 ALTER TABLE `loans` DISABLE KEYS */;
/*!40000 ALTER TABLE `loans` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `locations`
--

DROP TABLE IF EXISTS `locations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `locations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `address` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phone` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `gstin` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `isStore` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `locations_code_key` (`code`),
  KEY `locations_code_idx` (`code`),
  KEY `locations_isActive_idx` (`isActive`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `locations`
--

LOCK TABLES `locations` WRITE;
/*!40000 ALTER TABLE `locations` DISABLE KEYS */;
INSERT INTO `locations` VALUES (1,'BEL','Belagavi',NULL,'BSC Textiles, 1st Gate Road, Tilakwadi, Belagavi – 590006, Karnataka, India.','+91 90715 55508','bscdvgtechteam@gmail.com',NULL,1,1,0,'2026-11-30 06:52:00.171','2026-11-30 06:52:00.171'),(2,'DAV','Davangere',NULL,'BSC Textiles, Medical College Road, MCC B Block, Kuvempu Nagar, Davangere – 577004, Karnataka, India.','+91 90715 55508','bscdvgtechteam@gmail.com',NULL,1,1,0,'2026-11-30 06:52:00.176','2026-11-30 06:52:00.176'),(3,'SHI','Shivamogga',NULL,'BSC Textiles, Parekh Vinayak Mall, BH Road, Shivamogga, Karnataka, India.','+91 90715 55508','bscdvgtechteam@gmail.com',NULL,1,1,0,'2026-11-30 06:52:00.179','2026-11-30 06:52:00.179'),(4,'HUB','Hubballi / HQ',NULL,'BSC Textiles Head Office, Hubballi',NULL,NULL,NULL,1,1,0,'2026-11-30 06:52:00.182','2026-11-30 06:52:00.182');
/*!40000 ALTER TABLE `locations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `login_activities`
--

DROP TABLE IF EXISTS `login_activities`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `login_activities` (
  `id` int NOT NULL AUTO_INCREMENT,
  `userId` int DEFAULT NULL,
  `email` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `success` tinyint(1) NOT NULL,
  `ip` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userAgent` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `login_activities_userId_idx` (`userId`),
  KEY `login_activities_createdAt_idx` (`createdAt`),
  CONSTRAINT `login_activities_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=35 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `login_activities`
--

LOCK TABLES `login_activities` WRITE;
/*!40000 ALTER TABLE `login_activities` DISABLE KEYS */;
INSERT INTO `login_activities` VALUES (1,1,'admin@bsctextiles.com',1,'10.66.175.164','node','2026-11-30 06:54:09.998'),(2,1,'admin@bsctextiles.com',0,'10.10.30.29','node','2026-11-30 06:54:10.560'),(3,1,'admin@bsctextiles.com',1,'10.0.30.100','node','2026-11-30 06:54:10.640'),(4,NULL,'exec649183@bsctextiles.com',1,'10.82.82.162','node','2026-11-30 06:54:21.085'),(5,NULL,'mgr649183@bsctextiles.com',1,'10.61.27.47','node','2026-11-30 06:54:21.144'),(6,2,'hr@bsctextiles.com',1,'10.18.52.51','node','2026-11-30 06:54:38.962'),(7,1,'admin@bsctextiles.com',1,'10.70.165.124','node','2026-11-30 06:54:40.136'),(8,1,'admin@bsctextiles.com',1,'10.7.188.51','node','2026-11-30 06:54:45.062'),(9,1,'admin@bsctextiles.com',1,'10.183.168.189','node','2026-11-30 07:02:35.704'),(10,1,'admin@bsctextiles.com',0,'10.15.51.137','node','2026-11-30 07:02:36.024'),(11,1,'admin@bsctextiles.com',1,'10.102.198.172','node','2026-11-30 07:02:36.070'),(12,NULL,'exec154862@bsctextiles.com',1,'10.133.35.103','node','2026-11-30 07:02:42.740'),(13,NULL,'mgr154862@bsctextiles.com',1,'10.2.43.168','node','2026-11-30 07:02:42.864'),(14,1,'admin@bsctextiles.com',1,'::1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36','2026-11-30 07:07:25.619'),(15,1,'admin@bsctextiles.com',1,'127.0.0.1','curl/8.22.0','2026-12-01 17:23:50.480'),(16,1,'admin@bsctextiles.com',1,'127.0.0.1','curl/8.22.0','2026-12-01 17:25:50.529'),(17,1,'admin@bsctextiles.com',1,'127.0.0.1','curl/8.22.0','2026-12-01 17:34:37.719'),(18,1,'admin@bsctextiles.com',1,'127.0.0.1','curl/8.22.0','2026-12-01 17:37:29.559'),(19,1,'admin@bsctextiles.com',0,'127.0.0.1','curl/8.22.0','2026-12-01 17:37:29.658'),(20,1,'admin@bsctextiles.com',1,'127.0.0.1','curl/8.22.0','2026-12-01 17:45:53.250'),(21,2,'hr@bsctextiles.com',1,'127.0.0.1','curl/8.22.0','2026-12-01 17:46:29.023'),(22,1,'admin@bsctextiles.com',0,'127.0.0.1','curl/8.22.0','2026-12-01 17:46:29.152'),(23,1,'admin@bsctextiles.com',1,'127.0.0.1','curl/8.22.0','2026-12-01 17:49:54.266'),(24,1,'admin@bsctextiles.com',0,'127.0.0.1','curl/8.22.0','2026-12-01 17:49:54.361'),(25,1,'admin@bsctextiles.com',1,'127.0.0.1','curl/8.22.0','2026-12-01 18:50:28.152'),(26,2,'hr@bsctextiles.com',1,'127.0.0.1','curl/8.22.0','2026-12-01 18:59:32.368'),(27,1,'admin@bsctextiles.com',1,'10.154.118.138','node','2026-12-01 19:09:21.375'),(28,1,'admin@bsctextiles.com',0,'10.66.36.153','node','2026-12-01 19:09:24.268'),(29,1,'admin@bsctextiles.com',1,'10.68.137.24','node','2026-12-01 19:09:24.343'),(30,7,'exec357034@bsctextiles.com',1,'10.152.11.117','node','2026-12-01 19:10:05.916'),(31,8,'mgr357034@bsctextiles.com',1,'10.163.186.102','node','2026-12-01 19:10:06.031'),(32,2,'hr@bsctextiles.com',1,'10.151.32.133','node','2026-12-01 19:10:18.970'),(33,1,'admin@bsctextiles.com',1,'10.124.73.106','node','2026-12-01 19:10:19.304'),(34,1,'admin@bsctextiles.com',1,'10.135.61.48','node','2026-12-01 19:10:19.669');
/*!40000 ALTER TABLE `login_activities` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notification_settings`
--

DROP TABLE IF EXISTS `notification_settings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notification_settings` (
  `id` int NOT NULL AUTO_INCREMENT,
  `userId` int NOT NULL,
  `birthdayEnabled` tinyint(1) NOT NULL DEFAULT '1',
  `upcomingEnabled` tinyint(1) NOT NULL DEFAULT '1',
  `upcomingDays` int NOT NULL DEFAULT '7',
  `reminderTime` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '09:00',
  `notifyOwnLocationOnly` tinyint(1) NOT NULL DEFAULT '1',
  `notifyFloorManagers` tinyint(1) NOT NULL DEFAULT '1',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notification_settings_userId_key` (`userId`),
  CONSTRAINT `notification_settings_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notification_settings`
--

LOCK TABLES `notification_settings` WRITE;
/*!40000 ALTER TABLE `notification_settings` DISABLE KEYS */;
/*!40000 ALTER TABLE `notification_settings` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notifications`
--

DROP TABLE IF EXISTS `notifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notifications` (
  `id` int NOT NULL AUTO_INCREMENT,
  `userId` int DEFAULT NULL,
  `type` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `message` text COLLATE utf8mb4_unicode_ci,
  `link` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isRead` tinyint(1) NOT NULL DEFAULT '0',
  `readAt` datetime(3) DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `notifications_userId_isRead_idx` (`userId`,`isRead`),
  KEY `notifications_userId_createdAt_idx` (`userId`,`createdAt`),
  KEY `notifications_type_idx` (`type`),
  CONSTRAINT `notifications_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=20 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notifications`
--

LOCK TABLES `notifications` WRITE;
/*!40000 ALTER TABLE `notifications` DISABLE KEYS */;
INSERT INTO `notifications` VALUES (6,1,'REGISTRATION','New employee registration','QA Enhancement submitted a registration (REG-20261130-980D48).','/dashboard/registrations?status=PENDING',1,NULL,'2026-11-30 06:54:42.312'),(7,2,'REGISTRATION','New employee registration','QA Enhancement submitted a registration (REG-20261130-980D48).','/dashboard/registrations?status=PENDING',0,NULL,'2026-11-30 06:54:42.312'),(8,2,'REGISTRATION','Registration approved','QA Enhancement was approved with employee ID BSC0002.','/dashboard/employees/2',0,NULL,'2026-11-30 06:54:42.430'),(9,1,'REGISTRATION','New employee registration','QA Enhancement submitted a registration (REG-20261130-A9A187).','/dashboard/registrations?status=PENDING',1,NULL,'2026-11-30 06:54:42.520'),(10,2,'REGISTRATION','New employee registration','QA Enhancement submitted a registration (REG-20261130-A9A187).','/dashboard/registrations?status=PENDING',0,NULL,'2026-11-30 06:54:42.520'),(11,2,'EMPLOYEE','Employee record updated','QA Enhancement (BSC0002) was updated by System Administrator.','/dashboard/employees/2',0,NULL,'2026-11-30 06:54:42.663'),(12,2,'EMPLOYEE','Employee transferred','QA Enhancement (BSC0002) moved from QA Dept 1679960 › QA Section › QA Subsection to QA Dept Two 1679960 › QA Section Two.','/dashboard/employees/2',0,NULL,'2026-11-30 06:54:43.919'),(18,1,'REGISTRATION','New employee registration','gaganc b submitted a registration (REG-20261130-6F47FA).','/dashboard/registrations?status=PENDING',0,NULL,'2026-11-30 07:37:51.179'),(19,2,'REGISTRATION','New employee registration','gaganc b submitted a registration (REG-20261130-6F47FA).','/dashboard/registrations?status=PENDING',0,NULL,'2026-11-30 07:37:51.179');
/*!40000 ALTER TABLE `notifications` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_runs`
--

DROP TABLE IF EXISTS `payroll_runs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_runs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `period` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `processedById` int DEFAULT NULL,
  `processedAt` datetime(3) DEFAULT NULL,
  `approvedById` int DEFAULT NULL,
  `approvedAt` datetime(3) DEFAULT NULL,
  `paidAt` datetime(3) DEFAULT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `payroll_runs_period_status_idx` (`period`,`status`),
  KEY `payroll_runs_processedById_fkey` (`processedById`),
  KEY `payroll_runs_approvedById_fkey` (`approvedById`),
  CONSTRAINT `payroll_runs_approvedById_fkey` FOREIGN KEY (`approvedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `payroll_runs_processedById_fkey` FOREIGN KEY (`processedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_runs`
--

LOCK TABLES `payroll_runs` WRITE;
/*!40000 ALTER TABLE `payroll_runs` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_runs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payslips`
--

DROP TABLE IF EXISTS `payslips`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payslips` (
  `id` int NOT NULL AUTO_INCREMENT,
  `payrollRunId` int NOT NULL,
  `employeeId` int NOT NULL,
  `structureId` int NOT NULL,
  `basicSalary` double NOT NULL,
  `grossEarnings` double NOT NULL,
  `totalDeductions` double NOT NULL,
  `netPay` double NOT NULL,
  `earningsJson` json NOT NULL,
  `deductionsJson` json NOT NULL,
  `generatedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `status` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'GENERATED',
  PRIMARY KEY (`id`),
  UNIQUE KEY `payslips_payrollRunId_employeeId_key` (`payrollRunId`,`employeeId`),
  KEY `payslips_employeeId_idx` (`employeeId`),
  KEY `payslips_payrollRunId_idx` (`payrollRunId`),
  KEY `payslips_structureId_fkey` (`structureId`),
  CONSTRAINT `payslips_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `payslips_payrollRunId_fkey` FOREIGN KEY (`payrollRunId`) REFERENCES `payroll_runs` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `payslips_structureId_fkey` FOREIGN KEY (`structureId`) REFERENCES `salary_structures` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payslips`
--

LOCK TABLES `payslips` WRITE;
/*!40000 ALTER TABLE `payslips` DISABLE KEYS */;
/*!40000 ALTER TABLE `payslips` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `permissions`
--

DROP TABLE IF EXISTS `permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `permissions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `key` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `label` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `category` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'general',
  PRIMARY KEY (`id`),
  UNIQUE KEY `permissions_key_key` (`key`),
  KEY `permissions_category_idx` (`category`)
) ENGINE=InnoDB AUTO_INCREMENT=32 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `permissions`
--

LOCK TABLES `permissions` WRITE;
/*!40000 ALTER TABLE `permissions` DISABLE KEYS */;
INSERT INTO `permissions` VALUES (1,'dashboard.view','View dashboard','general'),(2,'employees.view','View employee records','general'),(3,'employees.create','Create employee records','general'),(4,'employees.edit','Edit employee records','general'),(5,'employees.status','Change employee status','general'),(6,'employees.delete','Delete employee records','general'),(7,'registrations.view','View registrations','general'),(8,'registrations.create','Register employees','general'),(9,'registrations.review','Approve or reject registrations','general'),(10,'documents.view','View employee documents','general'),(11,'documents.upload','Upload employee documents','general'),(12,'documents.verify','Verify employee documents','general'),(13,'documents.delete','Delete employee documents','general'),(14,'qr.view','View employee QR codes','general'),(15,'qr.manage','Generate, regenerate and revoke QR codes','general'),(16,'scan.use','Scan employee QR codes','general'),(17,'exports.view','Export reports','general'),(18,'masters.manage','Manage departments, sections and master data','general'),(19,'users.manage','Manage users and roles','general'),(20,'audit.view','View audit logs','general'),(21,'settings.manage','Manage system settings','general'),(22,'notifications.view','View notifications','general'),(23,'documents.manage_categories','Manage document categories and subcategories','general'),(24,'pf_esi.view','View PF and ESI statutory records','general'),(25,'pf_esi.manage','Manage PF and ESI statutory records','general'),(26,'bank.view','View employee bank records','general'),(27,'bank.manage','Manage employee bank records and passbook','general'),(28,'bank.view_unmasked','View unmasked bank account numbers','general'),(29,'job_applications.view','View job applications','general'),(30,'job_applications.manage','Manage job applications and candidate conversion','general'),(31,'employee.self_service','Access employee self service portal','general');
/*!40000 ALTER TABLE `permissions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `refresh_tokens`
--

DROP TABLE IF EXISTS `refresh_tokens`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `refresh_tokens` (
  `id` int NOT NULL AUTO_INCREMENT,
  `tokenHash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `familyId` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sessionId` varchar(191) COLLATE utf8mb4_unicode_ci NOT NULL,
  `userId` int NOT NULL,
  `used` tinyint(1) NOT NULL DEFAULT '0',
  `revoked` tinyint(1) NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `lastSeenAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `refresh_tokens_tokenHash_key` (`tokenHash`),
  KEY `refresh_tokens_familyId_idx` (`familyId`),
  KEY `refresh_tokens_sessionId_idx` (`sessionId`),
  KEY `refresh_tokens_createdAt_idx` (`createdAt`),
  CONSTRAINT `refresh_tokens_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `sessions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=17 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `refresh_tokens`
--

LOCK TABLES `refresh_tokens` WRITE;
/*!40000 ALTER TABLE `refresh_tokens` DISABLE KEYS */;
INSERT INTO `refresh_tokens` VALUES (1,'012f055bd09fabdd0abcd978e4760b1d4a836ccdd3168eed61cb88e420f56cb0','APYKz1opELnM-xrkkZ7Fbw','40d7456d-cf50-47a1-ac9d-a9dbf2984a93',1,0,0,'2026-12-01 11:53:50.471','2026-12-01 11:53:50.471'),(2,'42258310ea433eebda408bdfe7e4110a7b74e7d0316805dec14cf60ddb60cf21','WmtM1eLnGINnjaUcDID3hA','311e114d-9ac2-484f-baef-10b9ba5cee04',1,0,0,'2026-12-01 11:55:50.522','2026-12-01 11:55:50.522'),(3,'09373d9a7572701a7a5aed4c3aabbbd479a58adf6161123a9036b9effb3b16dd','RTMzmA8brKneu1VQtzxs-w','e2749786-681a-4eeb-89ff-1ff510325b6b',1,0,0,'2026-12-01 12:04:37.707','2026-12-01 12:04:37.707'),(4,'2e73d9561d53d2898e61ccca78a8bf755ae57c68b966b32fca66199eb95210df','b6YLDJynG9KPwMxImNUFhw','71a4681b-d509-47fc-b55a-c15f36d5e4d1',1,0,0,'2026-12-01 12:07:29.554','2026-12-01 12:07:29.554'),(5,'fc5f1c5a4c602571291ad61f8442289f98e51713f78be1436d21b93a534f4ec9','UqsZm4QcrCaGC3ZFHVZiMQ','843ffa89-0580-4933-8d95-aaeb4bad158d',1,0,0,'2026-12-01 12:15:53.246','2026-12-01 12:15:53.246'),(6,'ef4f46a08767875720827bd222a32c9f223909fa428d6d6fb48f73156ea41f22','HjDO8l6qzfcYtl8oCp8Dew','118f25a8-1ecc-4cc3-a55d-83f77f36e690',2,0,0,'2026-12-01 12:16:29.009','2026-12-01 12:16:29.009'),(7,'5edda348f8b00325932d1e27c5b217c3f9ba1737099f8d6e78ead6bdf72ef94a','-tGR5PxqpqhrgsxCYIJ0hg','aa9303b7-ef33-43aa-8a4e-de9bf4a0fa5a',1,0,0,'2026-12-01 12:19:54.261','2026-12-01 12:19:54.261'),(8,'6798519291916dd0c9966e0ef64af2271a1c437888a2f6c1fd5d7e4bc9befb2c','bJrCJG5oOvQnvcTL9Nf79g','3bd4c4d8-c4f8-484e-b9a4-8ba4d85dfcd4',1,0,0,'2026-12-01 13:20:28.146','2026-12-01 13:20:28.146'),(9,'4900a2618087555f0c307638c14a483f4b01bc1591c8c1bb061afe5f6fc201c9','cIpe7fgJh527SweaWNlVsw','69577e3f-853c-4afe-ad85-ae71618fe98b',2,0,0,'2026-12-01 13:29:32.363','2026-12-01 13:29:32.363'),(10,'2a72c6ee4d9f6683ae0d46f0872b7bfeb09521e9393dd15c2472314d1a68ac75','jUl-Anvw3NwzF-nr-bHt6Q','31422180-7b89-4cf9-b7eb-6e1ea10c5444',1,0,0,'2026-12-01 13:39:21.367','2026-12-01 13:39:21.367'),(11,'f665cc35fb4aeb0e302626b44eb09e1aac6cf7270cd1c54e3e73202eeb0baebb','q7VGsXsjHTTrbGYjq-XisA','60eb5c2c-615b-4556-b993-d0d29fde8cdd',1,0,0,'2026-12-01 13:39:24.337','2026-12-01 13:39:24.337'),(14,'9d0e127654a446442168adcd35e735d7057b0169c7aa03acbde86b95fdeaa48d','oniHFthckdrvtQCzlbpsdA','097ae085-9b6e-465d-b33b-776aa4f0af5c',2,0,0,'2026-12-01 13:40:18.966','2026-12-01 13:40:18.966'),(15,'4f08a9def6aa85e9b390e8b8c86691aa500c1df6ace7c223f954b7ffe3e76548','M3lWqSNSjK_yyA84NbCdYQ','0b68c462-dc65-48e2-8099-9c63573c0b27',1,0,0,'2026-12-01 13:40:19.299','2026-12-01 13:40:19.299'),(16,'ce255371936de2143e97487fd2cb642e1d7d2a04ef6190476e5de0d2ee0b0ecc','N2iu0CYLyPRBP4yw6e_qng','4e150b5b-0224-4f1e-a6e7-98afa76b7da0',1,0,0,'2026-12-01 13:40:19.665','2026-12-01 13:40:19.665');
/*!40000 ALTER TABLE `refresh_tokens` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `registration_documents`
--

DROP TABLE IF EXISTS `registration_documents`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `registration_documents` (
  `id` int NOT NULL AUTO_INCREMENT,
  `registrationId` int NOT NULL,
  `categoryCode` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fileName` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `filePath` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mimeType` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `size` int NOT NULL,
  `uploadedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `registration_documents_registrationId_idx` (`registrationId`),
  CONSTRAINT `registration_documents_registrationId_fkey` FOREIGN KEY (`registrationId`) REFERENCES `employee_registrations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `registration_documents`
--

LOCK TABLES `registration_documents` WRITE;
/*!40000 ALTER TABLE `registration_documents` DISABLE KEYS */;
/*!40000 ALTER TABLE `registration_documents` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `registration_statuses`
--

DROP TABLE IF EXISTS `registration_statuses`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `registration_statuses` (
  `code` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `color` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `registration_statuses`
--

LOCK TABLES `registration_statuses` WRITE;
/*!40000 ALTER TABLE `registration_statuses` DISABLE KEYS */;
INSERT INTO `registration_statuses` VALUES ('APPROVED','Approved',NULL,NULL,1,2),('CORRECTION_REQUESTED','Correction Requested',NULL,NULL,1,4),('PENDING','Pending HR Verification',NULL,NULL,1,1),('REJECTED','Rejected',NULL,NULL,1,3);
/*!40000 ALTER TABLE `registration_statuses` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `reporting_managers`
--

DROP TABLE IF EXISTS `reporting_managers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `reporting_managers` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `departmentId` int DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `reporting_managers_departmentId_idx` (`departmentId`),
  KEY `reporting_managers_isActive_idx` (`isActive`),
  CONSTRAINT `reporting_managers_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `reporting_managers`
--

LOCK TABLES `reporting_managers` WRITE;
/*!40000 ALTER TABLE `reporting_managers` DISABLE KEYS */;
INSERT INTO `reporting_managers` VALUES (1,'Ramesh Patil',NULL,NULL,NULL,NULL,1,'2026-11-30 06:52:01.825','2026-11-30 06:52:01.825'),(2,'Suresh Kulkarni',NULL,NULL,NULL,NULL,1,'2026-11-30 06:52:01.829','2026-11-30 06:52:01.829'),(3,'Anita Desai',NULL,NULL,NULL,NULL,1,'2026-11-30 06:52:01.834','2026-11-30 06:52:01.834');
/*!40000 ALTER TABLE `reporting_managers` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `role_module_access`
--

DROP TABLE IF EXISTS `role_module_access`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `role_module_access` (
  `roleId` int NOT NULL,
  `grant` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`roleId`,`grant`),
  CONSTRAINT `role_module_access_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `roles` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `role_module_access`
--

LOCK TABLES `role_module_access` WRITE;
/*!40000 ALTER TABLE `role_module_access` DISABLE KEYS */;
INSERT INTO `role_module_access` VALUES (2,'departments:delete'),(2,'employee_documents:delete'),(2,'employee_profile:delete'),(2,'pending_registrations:delete'),(3,'departments:delete'),(3,'employee_documents:delete'),(3,'employee_profile:delete'),(3,'pending_registrations:delete');
/*!40000 ALTER TABLE `role_module_access` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `role_permissions`
--

DROP TABLE IF EXISTS `role_permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `role_permissions` (
  `roleId` int NOT NULL,
  `permissionId` int NOT NULL,
  PRIMARY KEY (`roleId`,`permissionId`),
  KEY `role_permissions_permissionId_fkey` (`permissionId`),
  CONSTRAINT `role_permissions_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `permissions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `role_permissions_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `roles` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `role_permissions`
--

LOCK TABLES `role_permissions` WRITE;
/*!40000 ALTER TABLE `role_permissions` DISABLE KEYS */;
INSERT INTO `role_permissions` VALUES (1,1),(2,1),(3,1),(4,1),(1,2),(2,2),(3,2),(4,2),(1,3),(2,3),(1,4),(2,4),(3,4),(1,5),(2,5),(1,6),(2,6),(1,7),(2,7),(3,7),(1,8),(2,8),(3,8),(1,9),(2,9),(1,10),(2,10),(3,10),(4,10),(1,11),(2,11),(3,11),(1,12),(2,12),(1,13),(2,13),(1,14),(2,14),(3,14),(4,14),(1,15),(2,15),(1,16),(2,16),(3,16),(1,17),(2,17),(1,18),(2,18),(1,19),(1,20),(1,21),(1,22),(2,22),(3,22),(4,22),(1,23),(2,23),(1,24),(2,24),(3,24),(1,25),(2,25),(3,25),(1,26),(2,26),(3,26),(1,27),(2,27),(3,27),(1,28),(2,28),(1,29),(2,29),(3,29),(1,30),(2,30),(3,30),(1,31),(2,31),(3,31);
/*!40000 ALTER TABLE `role_permissions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `roles`
--

DROP TABLE IF EXISTS `roles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `roles` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  `isSystem` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `roles_code_key` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `roles`
--

LOCK TABLES `roles` WRITE;
/*!40000 ALTER TABLE `roles` DISABLE KEYS */;
INSERT INTO `roles` VALUES (1,'SUPER_ADMIN','Super Admin','Complete system access, users, masters, audit logs and settings.','2026-11-30 06:52:00.132','2026-11-30 06:52:00.132',0),(2,'HR_ADMIN','HR Admin','Manage employee records, registrations, documents, QR codes and exports.','2026-11-30 06:52:00.148','2026-11-30 06:52:00.148',0),(3,'HR_EXECUTIVE','HR Executive','Register employees, update details, upload documents and scan QR codes.','2026-11-30 06:52:00.156','2026-11-30 06:52:00.156',0),(4,'LOCATION_MANAGER','Location Manager','Read-only access to employees and documents of the assigned location.','2026-11-30 06:52:00.162','2026-11-30 06:52:00.162',0);
/*!40000 ALTER TABLE `roles` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `salary_components`
--

DROP TABLE IF EXISTS `salary_components`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `salary_components` (
  `id` int NOT NULL AUTO_INCREMENT,
  `structureId` int NOT NULL,
  `name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `calculationType` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value` double NOT NULL,
  `isTaxable` tinyint(1) NOT NULL DEFAULT '0',
  `isStatutory` tinyint(1) NOT NULL DEFAULT '0',
  `displayOrder` int NOT NULL DEFAULT '0',
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `salary_components_structureId_code_key` (`structureId`,`code`),
  CONSTRAINT `salary_components_structureId_fkey` FOREIGN KEY (`structureId`) REFERENCES `salary_structures` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `salary_components`
--

LOCK TABLES `salary_components` WRITE;
/*!40000 ALTER TABLE `salary_components` DISABLE KEYS */;
/*!40000 ALTER TABLE `salary_components` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `salary_structures`
--

DROP TABLE IF EXISTS `salary_structures`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `salary_structures` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` text COLLATE utf8mb4_unicode_ci,
  `basicPercent` double NOT NULL DEFAULT '40',
  `hraPercent` double NOT NULL DEFAULT '40',
  `daPercent` double NOT NULL DEFAULT '0',
  `conveyanceAllowance` double NOT NULL DEFAULT '0',
  `medicalAllowance` double NOT NULL DEFAULT '0',
  `specialAllowance` double NOT NULL DEFAULT '0',
  `pfApplicable` tinyint(1) NOT NULL DEFAULT '1',
  `esiApplicable` tinyint(1) NOT NULL DEFAULT '1',
  `ptApplicable` tinyint(1) NOT NULL DEFAULT '1',
  `taxApplicable` tinyint(1) NOT NULL DEFAULT '1',
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `effectiveFrom` date NOT NULL,
  `effectiveTo` date DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `salary_structures_name_key` (`name`),
  KEY `salary_structures_isActive_idx` (`isActive`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `salary_structures`
--

LOCK TABLES `salary_structures` WRITE;
/*!40000 ALTER TABLE `salary_structures` DISABLE KEYS */;
/*!40000 ALTER TABLE `salary_structures` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `schema_migrations`
--

DROP TABLE IF EXISTS `schema_migrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `schema_migrations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `filename` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `appliedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `schema_migrations_filename_key` (`filename`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `schema_migrations`
--

LOCK TABLES `schema_migrations` WRITE;
/*!40000 ALTER TABLE `schema_migrations` DISABLE KEYS */;
INSERT INTO `schema_migrations` VALUES (1,'001_baseline.sql','2026-12-01 17:23:46.536'),(2,'002_loans.sql','2026-12-01 17:23:46.971'),(3,'003_birthday_management.sql','2026-12-01 17:23:47.379'),(4,'004_registration_documents_additional_info.sql','2026-12-01 17:23:47.600'),(5,'005_rbac_teams_module_access.sql','2026-12-01 17:23:48.836'),(6,'006_deletion_management.sql','2026-12-01 17:23:48.888'),(7,'007_user_data_scope.sql','2026-12-01 17:23:49.172'),(8,'008_profile_sections_download_print.sql','2026-12-01 17:23:49.178'),(9,'009_refresh_tokens.sql','2026-12-01 17:23:49.234');
/*!40000 ALTER TABLE `schema_migrations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `sessions`
--

DROP TABLE IF EXISTS `sessions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sessions` (
  `id` varchar(191) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tokenHash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `userId` int NOT NULL,
  `expiresAt` datetime(3) NOT NULL,
  `lastSeenAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `ip` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `userAgent` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `sessions_tokenHash_key` (`tokenHash`),
  KEY `sessions_userId_idx` (`userId`),
  KEY `sessions_expiresAt_idx` (`expiresAt`),
  CONSTRAINT `sessions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sessions`
--

LOCK TABLES `sessions` WRITE;
/*!40000 ALTER TABLE `sessions` DISABLE KEYS */;
INSERT INTO `sessions` VALUES ('097ae085-9b6e-465d-b33b-776aa4f0af5c','f38edc8e1fd8c6408fe0b10cd1ea3b10b569aa4456f0c974443fc5f351deeae6',2,'2026-12-01 14:40:18.962','2026-12-01 13:40:18.962','10.151.32.133','node','2026-12-01 19:10:18.963'),('0b68c462-dc65-48e2-8099-9c63573c0b27','70621c6cdbaa08d8be2f5588da020a542bea816b3bbbaf24e30c7bd22fccaa94',1,'2026-12-01 14:40:19.294','2026-12-01 13:40:19.294','10.124.73.106','node','2026-12-01 19:10:19.296'),('118f25a8-1ecc-4cc3-a55d-83f77f36e690','aa40196de6a961accfee7013c72c2141935124de4e326da755630a98e117de4c',2,'2026-12-01 13:16:29.004','2026-12-01 12:16:29.004','127.0.0.1','curl/8.22.0','2026-12-01 17:46:29.004'),('311e114d-9ac2-484f-baef-10b9ba5cee04','9a13f71a1b4db40d406bc735da4f27efe80566a2c5a256d4b3205569da69c1b7',1,'2026-12-01 12:55:50.512','2026-12-01 11:55:50.512','127.0.0.1','curl/8.22.0','2026-12-01 17:25:50.514'),('31422180-7b89-4cf9-b7eb-6e1ea10c5444','fc71027fa32e9458a7706a86ee0adeda1c7307d69672cfa1c69e9e9b005ff42d',1,'2026-12-01 14:39:21.357','2026-12-01 13:39:21.357','10.154.118.138','node','2026-12-01 19:09:21.362'),('3bd4c4d8-c4f8-484e-b9a4-8ba4d85dfcd4','0963fc5583168c5209e81addb5fce5b3804ab6e008ec48d0ed1a6d3f30d49547',1,'2026-12-01 14:20:28.140','2026-12-01 13:20:28.140','127.0.0.1','curl/8.22.0','2026-12-01 18:50:28.140'),('40d7456d-cf50-47a1-ac9d-a9dbf2984a93','3c5321af01a92f70f9aba5b8e1036d99b6046ae6122c08a79b528a1a0f386984',1,'2026-12-01 12:53:50.378','2026-12-01 11:53:50.378','127.0.0.1','curl/8.22.0','2026-12-01 17:23:50.380'),('4e150b5b-0224-4f1e-a6e7-98afa76b7da0','ab80ff15641280f8dd8bb50ca62b0690de7fd1300e3d4809202d83bf52a976c0',1,'2026-12-01 14:40:19.658','2026-12-01 13:40:19.658','10.135.61.48','node','2026-12-01 19:10:19.659'),('60eb5c2c-615b-4556-b993-d0d29fde8cdd','4bbfb8e33708eb397088254f8fcbebb083ff20985f662c1d2805ac110d288b4d',1,'2026-12-01 14:39:24.332','2026-12-01 13:39:24.332','10.68.137.24','node','2026-12-01 19:09:24.333'),('69577e3f-853c-4afe-ad85-ae71618fe98b','aa35a4dce332af2f19523900192d775337c2aaed73c8a2e75b94880ca3a7c76e',2,'2026-12-01 14:29:32.357','2026-12-01 13:29:32.357','127.0.0.1','curl/8.22.0','2026-12-01 18:59:32.358'),('71a4681b-d509-47fc-b55a-c15f36d5e4d1','a97438a64506a44b1e1bd7d99264ec29f02700be3cbab4575f9a166a0ad748f5',1,'2026-12-01 13:07:29.549','2026-12-01 12:07:29.549','127.0.0.1','curl/8.22.0','2026-12-01 17:37:29.550'),('843ffa89-0580-4933-8d95-aaeb4bad158d','2e960198bb2405a21f66e92b44ca69a81a943dbb05ad872044c506bd51283ccf',1,'2026-12-01 13:15:53.240','2026-12-01 12:15:53.240','127.0.0.1','curl/8.22.0','2026-12-01 17:45:53.241'),('aa9303b7-ef33-43aa-8a4e-de9bf4a0fa5a','c76ab4b619043f90c7d487e48950cdc23ac120bb461db799481b141c1156fdb9',1,'2026-12-01 13:19:54.256','2026-12-01 12:19:54.256','127.0.0.1','curl/8.22.0','2026-12-01 17:49:54.258'),('cmx2wx2dc0001kqfsj0qhfup1','87fe0dd5941baf99a1a481b72aecf7221f792a2880c9c05da29ad303330678d1',1,'2026-11-30 18:54:09.980','2026-11-30 06:54:09.980','10.66.175.164','node','2026-11-30 06:54:09.984'),('cmx2wx2vf0003kqfs8m4im09w','5270aefbecd78aab49ea62fc46d3eb00af5c70b0e6f6a9d72bd8beaa71c24367',1,'2026-11-30 18:54:10.632','2026-11-30 06:54:10.632','10.0.30.100','node','2026-11-30 06:54:10.635'),('cmx2wxpmj000bkqfswpaq7a1v','720efc7093d05d4ba0b548184ad85fa5b67dee3b28011e3ce157e9f8e9862366',1,'2026-11-30 18:54:40.120','2026-11-30 06:54:40.120','10.70.165.124','node','2026-11-30 06:54:40.123'),('cmx2wxtfl000dkqfsqg1oib8b','94d20e0da58b0dc018d330d1d67266043d05cfc2e1f1705ef2bd65bf00d5c7e7',1,'2026-11-30 18:54:45.054','2026-11-30 06:54:45.054','10.7.188.51','node','2026-11-30 06:54:45.057'),('cmx2x7wl0000fkqfsjhsxv7f9','2a35f195dcbd62780ad1e13946c534d410054b0a6fbc3e64a18c510618bc90f8',1,'2026-11-30 19:02:35.699','2026-11-30 07:02:35.699','10.183.168.189','node','2026-11-30 07:02:35.700'),('cmx2x7wv6000hkqfs4gi4jhnj','6cb06cec6c6b3b9612e57a951366ec6d9f5f8dba594a0a378fd10eda0322f529',1,'2026-11-30 19:02:36.065','2026-11-30 07:02:36.065','10.102.198.172','node','2026-11-30 07:02:36.066'),('cmx2xe49z0001kqq43iu9vk2r','cf4395e4b79fa1a3e88fe7da5ad43e4515588490ba9bbad806704a7cb02e6bc9',1,'2026-11-30 19:07:25.603','2026-11-30 07:45:54.078','::1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36','2026-11-30 07:07:25.607'),('e2749786-681a-4eeb-89ff-1ff510325b6b','0caf22994cb8667e6c50dd1fcbc6194db1c8852cf7d940fa15c516594c580a3b',1,'2026-12-01 13:04:37.692','2026-12-01 12:04:37.692','127.0.0.1','curl/8.22.0','2026-12-01 17:34:37.693');
/*!40000 ALTER TABLE `sessions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `subsections`
--

DROP TABLE IF EXISTS `subsections`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `subsections` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `nameKn` varchar(140) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sectionId` int NOT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `sortOrder` int NOT NULL DEFAULT '0',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `subsections_name_sectionId_key` (`name`,`sectionId`),
  KEY `subsections_sectionId_idx` (`sectionId`),
  KEY `subsections_isActive_idx` (`isActive`),
  CONSTRAINT `subsections_sectionId_fkey` FOREIGN KEY (`sectionId`) REFERENCES `employee_sections` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=99 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `subsections`
--

LOCK TABLES `subsections` WRITE;
/*!40000 ALTER TABLE `subsections` DISABLE KEYS */;
INSERT INTO `subsections` VALUES (1,'Silk','ಸಿಲ್ಕ್',21,1,1,'2026-11-30 06:52:00.319','2026-11-30 06:52:00.319'),(2,'Cotton','ಹತ್ತಿ',21,1,2,'2026-11-30 06:52:00.323','2026-11-30 06:52:00.323'),(3,'Designer','ವಿನ್ಯಾಸಕ',21,1,3,'2026-11-30 06:52:00.326','2026-11-30 06:52:00.326'),(4,'Bridal','ವಧು',21,1,4,'2026-11-30 06:52:00.330','2026-11-30 06:52:00.330'),(5,'Printed','ಮುದ್ರಿತ',21,1,5,'2026-11-30 06:52:00.333','2026-11-30 06:52:00.333'),(6,'Shirts','ಅಂಗಿ',22,1,1,'2026-11-30 06:52:00.345','2026-11-30 06:52:00.345'),(7,'Trousers','ಪ್ಯಾಂಟ್',22,1,2,'2026-11-30 06:52:00.349','2026-11-30 06:52:00.349'),(8,'Blazers','ಬ್ಲೇಜರ್',22,1,3,'2026-11-30 06:52:00.353','2026-11-30 06:52:00.353'),(9,'Suits','ಸೂಟ್',22,1,4,'2026-11-30 06:52:00.358','2026-11-30 06:52:00.358'),(10,'T-shirts','ಟಿ-ಶರ್ಟ್',23,1,1,'2026-11-30 06:52:00.366','2026-11-30 06:52:00.366'),(11,'Jeans','ಜೀನ್ಸ್',23,1,2,'2026-11-30 06:52:00.369','2026-11-30 06:52:00.369'),(12,'Shorts','ಶಾರ್ಟ್ಸ್',23,1,3,'2026-11-30 06:52:00.373','2026-11-30 06:52:00.373'),(13,'Casual Shirts','ಸಾಂದರ್ಭಿಕ ಅಂಗಿ',23,1,4,'2026-11-30 06:52:00.377','2026-11-30 06:52:00.377'),(14,'Kurta','ಕುರ್ತಾ',24,1,1,'2026-11-30 06:52:00.385','2026-11-30 06:52:00.385'),(15,'Sherwani','ಶೇರ್ವಾನಿ',24,1,2,'2026-11-30 06:52:00.388','2026-11-30 06:52:00.388'),(16,'Dhoti','ಧೋತಿ',24,1,3,'2026-11-30 06:52:00.392','2026-11-30 06:52:00.392'),(17,'Kurtis','ಕುರ್ತಿ',25,1,1,'2026-11-30 06:52:00.403','2026-11-30 06:52:00.403'),(18,'Salwar Suits','ಸಲ್ವಾರ್ ಸೂಟ್',25,1,2,'2026-11-30 06:52:00.406','2026-11-30 06:52:00.406'),(19,'Lehenga','ಲೆಹೆಂಗಾ',25,1,3,'2026-11-30 06:52:00.410','2026-11-30 06:52:00.410'),(20,'Dress Materials','ಡ್ರೆಸ್ ಮೆಟೀರಿಯಲ್',25,1,4,'2026-11-30 06:52:00.413','2026-11-30 06:52:00.413'),(21,'Tops','ಟಾಪ್',26,1,1,'2026-11-30 06:52:00.421','2026-11-30 06:52:00.421'),(22,'Jeans','ಜೀನ್ಸ್',26,1,2,'2026-11-30 06:52:00.427','2026-11-30 06:52:00.427'),(23,'Dresses','ಡ್ರೆಸ್',26,1,3,'2026-11-30 06:52:00.431','2026-11-30 06:52:00.431'),(24,'Leggings','ಲೆಗಿಂಗ್ಸ್',26,1,4,'2026-11-30 06:52:00.434','2026-11-30 06:52:00.434'),(25,'Shirts','ಅಂಗಿ',27,1,1,'2026-11-30 06:52:00.443','2026-11-30 06:52:00.443'),(26,'T-shirts','ಟಿ-ಶರ್ಟ್',27,1,2,'2026-11-30 06:52:00.446','2026-11-30 06:52:00.446'),(27,'Jeans','ಜೀನ್ಸ್',27,1,3,'2026-11-30 06:52:00.450','2026-11-30 06:52:00.450'),(28,'Ethnic Wear','ಸಾಂಪ್ರದಾಯಿಕ ಉಡುಪು',27,1,4,'2026-11-30 06:52:00.453','2026-11-30 06:52:00.453'),(29,'Frocks','ಫ್ರಾಕ್',28,1,1,'2026-11-30 06:52:00.461','2026-11-30 06:52:00.461'),(30,'Dresses','ಡ್ರೆಸ್',28,1,2,'2026-11-30 06:52:00.464','2026-11-30 06:52:00.464'),(31,'Tops','ಟಾಪ್',28,1,3,'2026-11-30 06:52:00.468','2026-11-30 06:52:00.468'),(32,'Ethnic Wear','ಸಾಂಪ್ರದಾಯಿಕ ಉಡುಪು',28,1,4,'2026-11-30 06:52:00.476','2026-11-30 06:52:00.476'),(33,'Newborn Clothing','ನವಜಾತ ಉಡುಪು',29,1,1,'2026-11-30 06:52:00.484','2026-11-30 06:52:00.484'),(34,'Baby Accessories','ಶಿಶು ಪರಿಕರಗಳು',29,1,2,'2026-11-30 06:52:00.488','2026-11-30 06:52:00.488'),(35,'Face','ಮುಖ',30,1,1,'2026-11-30 06:52:00.499','2026-11-30 06:52:00.499'),(36,'Eyes','ಕಣ್ಣು',30,1,2,'2026-11-30 06:52:00.502','2026-11-30 06:52:00.502'),(37,'Lips','ತುಟಿ',30,1,3,'2026-11-30 06:52:00.505','2026-11-30 06:52:00.505'),(38,'Nails','ಉಗುರು',30,1,4,'2026-11-30 06:52:00.508','2026-11-30 06:52:00.508'),(39,'Skin Care','ಚರ್ಮ ಆರೈಕೆ',31,1,1,'2026-11-30 06:52:00.515','2026-11-30 06:52:00.515'),(40,'Hair Care','ಕೂದಲು ಆರೈಕೆ',31,1,2,'2026-11-30 06:52:00.518','2026-11-30 06:52:00.518'),(41,'Fragrances','ಸುಗಂಧ',31,1,3,'2026-11-30 06:52:00.521','2026-11-30 06:52:00.521'),(42,'Handbags','ಕೈಚೀಲ',32,1,1,'2026-11-30 06:52:00.532','2026-11-30 06:52:00.532'),(43,'Jewellery','ಆಭರಣ',32,1,2,'2026-11-30 06:52:00.536','2026-11-30 06:52:00.536'),(44,'Belts','ಬೆಲ್ಟ್',32,1,3,'2026-11-30 06:52:00.541','2026-11-30 06:52:00.541'),(45,'Wallets','ವಾಲೆಟ್',32,1,4,'2026-11-30 06:52:00.545','2026-11-30 06:52:00.545'),(46,'Men\'s Footwear','ಪುರುಷರ ಪಾದರಕ್ಷೆ',33,1,1,'2026-11-30 06:52:00.554','2026-11-30 06:52:00.554'),(47,'Women\'s Footwear','ಮಹಿಳೆಯರ ಪಾದರಕ್ಷೆ',33,1,2,'2026-11-30 06:52:00.558','2026-11-30 06:52:00.558'),(48,'Kids\' Footwear','ಮಕ್ಕಳ ಪಾದರಕ್ಷೆ',33,1,3,'2026-11-30 06:52:00.561','2026-11-30 06:52:00.561'),(49,'Bedsheets','ಹಾಸಿಗೆ ಹೊದಿಕೆ',34,1,1,'2026-11-30 06:52:00.571','2026-11-30 06:52:00.571'),(50,'Curtains','ಪರದೆ',34,1,2,'2026-11-30 06:52:00.574','2026-11-30 06:52:00.574'),(51,'Towels','ಟವೆಲ್',34,1,3,'2026-11-30 06:52:00.577','2026-11-30 06:52:00.577'),(52,'Blankets','ಕಂಬಳಿ',34,1,4,'2026-11-30 06:52:00.581','2026-11-30 06:52:00.581'),(53,'Cotton','ಹತ್ತಿ',35,1,1,'2026-11-30 06:52:00.591','2026-11-30 06:52:00.591'),(54,'Silk','ಸಿಲ್ಕ್',35,1,2,'2026-11-30 06:52:00.594','2026-11-30 06:52:00.594'),(55,'Polyester','ಪಾಲಿಯೆಸ್ಟರ್',35,1,3,'2026-11-30 06:52:00.597','2026-11-30 06:52:00.597'),(56,'Linen','ನಾರು',35,1,4,'2026-11-30 06:52:00.600','2026-11-30 06:52:00.600'),(57,'Men\'s Innerwear','ಪುರುಷರ ಒಳ ಉಡುಪು',36,1,1,'2026-11-30 06:52:00.611','2026-11-30 06:52:00.611'),(58,'Women\'s Innerwear','ಮಹಿಳೆಯರ ಒಳ ಉಡುಪು',36,1,2,'2026-11-30 06:52:00.617','2026-11-30 06:52:00.617'),(59,'Kids\' Innerwear','ಮಕ್ಕಳ ಒಳ ಉಡುಪು',36,1,3,'2026-11-30 06:52:00.621','2026-11-30 06:52:00.621'),(60,'Cash Billing','ನಗದು ಬಿಲ್ಲಿಂಗ್',37,1,1,'2026-11-30 06:52:00.638','2026-11-30 06:52:00.638'),(61,'Digital Payments','ಡಿಜಿಟಲ್ ಪಾವತಿ',37,1,2,'2026-11-30 06:52:00.642','2026-11-30 06:52:00.642'),(62,'Returns','ವಾಪಸಾತಿ',37,1,3,'2026-11-30 06:52:00.646','2026-11-30 06:52:00.646'),(63,'Receiving','ಸ್ವೀಕಾರ',38,1,1,'2026-11-30 06:52:00.657','2026-11-30 06:52:00.657'),(64,'Stockroom','ದಾಸ್ತಾನು ಕೊಠಡಿ',38,1,2,'2026-11-30 06:52:00.661','2026-11-30 06:52:00.661'),(65,'Stock Transfers','ದಾಸ್ತಾನು ವರ್ಗಾವಣೆ',38,1,3,'2026-11-30 06:52:00.664','2026-11-30 06:52:00.664'),(66,'Window Display','ಕಿಟಕಿ ಪ್ರದರ್ಶನ',39,1,1,'2026-11-30 06:52:00.678','2026-11-30 06:52:00.678'),(67,'Floor Display','ಮಹಡಿ ಪ್ರದರ್ಶನ',39,1,2,'2026-11-30 06:52:00.684','2026-11-30 06:52:00.684'),(68,'Mannequins','ಮ್ಯಾನೆಕ್ವಿನ್',39,1,3,'2026-11-30 06:52:00.687','2026-11-30 06:52:00.687'),(69,'Recruitment','ನೇಮಕಾತಿ',40,1,1,'2026-11-30 06:52:00.701','2026-11-30 06:52:00.701'),(70,'Attendance','ಹಾಜರಾತಿ',40,1,2,'2026-11-30 06:52:00.705','2026-11-30 06:52:00.705'),(71,'Leave','ರಜೆ',40,1,3,'2026-11-30 06:52:00.708','2026-11-30 06:52:00.708'),(72,'Salary Processing','ಸಂಬಳ ಪ್ರಕ್ರಿಯೆ',41,1,1,'2026-11-30 06:52:00.721','2026-11-30 06:52:00.721'),(73,'Incentives','ಪ್ರೋತ್ಸಾಹಧನ',41,1,2,'2026-11-30 06:52:00.725','2026-11-30 06:52:00.725'),(74,'Deductions','ಕಡಿತಗಳು',41,1,3,'2026-11-30 06:52:00.729','2026-11-30 06:52:00.729'),(75,'Accounts Payable','ಪಾವತಿ ಖಾತೆಗಳು',42,1,1,'2026-11-30 06:52:00.754','2026-11-30 06:52:00.754'),(76,'Accounts Receivable','ಸ್ವೀಕೃತಿ ಖಾತೆಗಳು',42,1,2,'2026-11-30 06:52:00.759','2026-11-30 06:52:00.759'),(77,'Expenses','ಖರ್ಚುಗಳು',42,1,3,'2026-11-30 06:52:00.761','2026-11-30 06:52:00.761'),(78,'Complaints','ದೂರುಗಳು',43,1,1,'2026-11-30 06:52:00.771','2026-11-30 06:52:00.771'),(79,'Exchanges','ವಿನಿಮಯ',43,1,2,'2026-11-30 06:52:00.777','2026-11-30 06:52:00.777'),(80,'Returns','ವಾಪಸಾತಿ',43,1,3,'2026-11-30 06:52:00.781','2026-11-30 06:52:00.781'),(81,'Entry','ಪ್ರವೇಶ',44,1,1,'2026-11-30 06:52:00.793','2026-11-30 06:52:00.793'),(82,'Exit','ನಿರ್ಗಮನ',44,1,2,'2026-11-30 06:52:00.796','2026-11-30 06:52:00.796'),(83,'Loss Prevention','ನಷ್ಟ ತಡೆ',44,1,3,'2026-11-30 06:52:00.799','2026-11-30 06:52:00.799'),(84,'Cleaning','ಸ್ವಚ್ಛತೆ',45,1,1,'2026-11-30 06:52:00.811','2026-11-30 06:52:00.811'),(85,'Maintenance','ನಿರ್ವಹಣೆ',45,1,2,'2026-11-30 06:52:00.814','2026-11-30 06:52:00.814'),(86,'Store Management','ಅಂಗಡಿ ನಿರ್ವಹಣೆ',46,1,1,'2026-11-30 06:52:00.823','2026-11-30 06:52:00.823'),(87,'Floor Management','ಮಹಡಿ ನಿರ್ವಹಣೆ',46,1,2,'2026-11-30 06:52:00.827','2026-11-30 06:52:00.827'),(88,'Hardware','ಹಾರ್ಡ್‌ವೇರ್',47,1,1,'2026-11-30 06:52:00.839','2026-11-30 06:52:00.839'),(89,'Software','ಸಾಫ್ಟ್‌ವೇರ್',47,1,2,'2026-11-30 06:52:00.842','2026-11-30 06:52:00.842'),(90,'Network','ನೆಟ್‌ವರ್ಕ್',47,1,3,'2026-11-30 06:52:00.844','2026-11-30 06:52:00.844'),(91,'Digital Marketing','ಡಿಜಿಟಲ್ ಮಾರ್ಕೆಟಿಂಗ್',48,1,1,'2026-11-30 06:52:00.855','2026-11-30 06:52:00.855'),(92,'Campaigns','ಪ್ರಚಾರಾಂದೋಲನಗಳು',48,1,2,'2026-11-30 06:52:00.859','2026-11-30 06:52:00.859'),(93,'Events','ಕಾರ್ಯಕ್ರಮಗಳು',48,1,3,'2026-11-30 06:52:00.862','2026-11-30 06:52:00.862'),(94,'Order Processing','ಆರ್ಡರ್ ಪ್ರಕ್ರಿಯೆ',49,1,1,'2026-11-30 06:52:00.873','2026-11-30 06:52:00.873'),(95,'Packing','ಪ್ಯಾಕಿಂಗ್',49,1,2,'2026-11-30 06:52:00.877','2026-11-30 06:52:00.877'),(96,'Dispatch','ರವಾನೆ',49,1,3,'2026-11-30 06:52:00.881','2026-11-30 06:52:00.881'),(98,'QA Subsection',NULL,53,1,0,'2026-12-01 19:10:24.703','2026-12-01 13:40:24.702');
/*!40000 ALTER TABLE `subsections` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `system_health_logs`
--

DROP TABLE IF EXISTS `system_health_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `system_health_logs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `service` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `latencyMs` int DEFAULT NULL,
  `errorMessage` text COLLATE utf8mb4_unicode_ci,
  `checkedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `system_health_logs_service_checkedAt_idx` (`service`,`checkedAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `system_health_logs`
--

LOCK TABLES `system_health_logs` WRITE;
/*!40000 ALTER TABLE `system_health_logs` DISABLE KEYS */;
/*!40000 ALTER TABLE `system_health_logs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `system_settings`
--

DROP TABLE IF EXISTS `system_settings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `system_settings` (
  `id` int NOT NULL AUTO_INCREMENT,
  `key` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value` text COLLATE utf8mb4_unicode_ci,
  `group` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'general',
  `dataType` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'string',
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `system_settings_key_key` (`key`),
  KEY `system_settings_group_idx` (`group`)
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `system_settings`
--

LOCK TABLES `system_settings` WRITE;
/*!40000 ALTER TABLE `system_settings` DISABLE KEYS */;
INSERT INTO `system_settings` VALUES (1,'company_name','BSC Textiles','general','string','2026-11-30 06:52:01.836'),(2,'company_tagline','Employee Management & Digital Records','general','string','2026-12-01 13:40:18.859'),(3,'company_address','BSC Textiles, Hubballi, Karnataka','general','string','2026-11-30 06:52:01.845'),(4,'company_phone','+91 00000 00000','general','string','2026-11-30 06:52:01.848'),(5,'company_email','hr@bsctextiles.com','general','string','2026-11-30 06:52:01.851'),(6,'employee_id_prefix','BSC','general','string','2026-11-30 06:52:01.854'),(7,'employee_id_padding','4','general','string','2026-11-30 06:52:01.857');
/*!40000 ALTER TABLE `system_settings` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `team_module_access`
--

DROP TABLE IF EXISTS `team_module_access`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `team_module_access` (
  `teamId` int NOT NULL,
  `grant` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`teamId`,`grant`),
  CONSTRAINT `team_module_access_teamId_fkey` FOREIGN KEY (`teamId`) REFERENCES `teams` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `team_module_access`
--

LOCK TABLES `team_module_access` WRITE;
/*!40000 ALTER TABLE `team_module_access` DISABLE KEYS */;
/*!40000 ALTER TABLE `team_module_access` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `teams`
--

DROP TABLE IF EXISTS `teams`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `teams` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `managerId` int DEFAULT NULL,
  `isActive` tinyint(1) NOT NULL DEFAULT '1',
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `teams_name_key` (`name`),
  KEY `teams_managerId_idx` (`managerId`),
  CONSTRAINT `teams_managerId_fkey` FOREIGN KEY (`managerId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `teams`
--

LOCK TABLES `teams` WRITE;
/*!40000 ALTER TABLE `teams` DISABLE KEYS */;
/*!40000 ALTER TABLE `teams` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `translations`
--

DROP TABLE IF EXISTS `translations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `translations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `locale` varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `key` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `source` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'manual',
  `reviewed` tinyint(1) NOT NULL DEFAULT '0',
  `updatedById` int DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `translations_locale_key_key` (`locale`,`key`),
  KEY `translations_locale_idx` (`locale`)
) ENGINE=InnoDB AUTO_INCREMENT=220 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `translations`
--

LOCK TABLES `translations` WRITE;
/*!40000 ALTER TABLE `translations` DISABLE KEYS */;
INSERT INTO `translations` VALUES (1,'kn','app.tagline','ನೌಕರ ನಿರ್ವಹಣೆ ಮತ್ತು ಡಿಜಿಟಲ್ ದಾಖಲೆಗಳು','manual',1,NULL,'2026-11-30 06:52:00.884','2026-11-30 06:52:00.884'),(2,'kn','nav.dashboard','ಡ್ಯಾಶ್‌ಬೋರ್ಡ್','manual',1,NULL,'2026-11-30 06:52:00.891','2026-11-30 06:52:00.891'),(3,'kn','nav.registration','ನೌಕರ ನೋಂದಣಿ','manual',1,NULL,'2026-11-30 06:52:00.895','2026-11-30 06:52:00.895'),(4,'kn','nav.pendingRegistrations','ಬಾಕಿ ನೋಂದಣಿಗಳು','manual',1,NULL,'2026-11-30 06:52:00.898','2026-11-30 06:52:00.898'),(5,'kn','nav.employees','ನೌಕರ ಪಟ್ಟಿ','manual',1,NULL,'2026-11-30 06:52:00.901','2026-11-30 06:52:00.901'),(6,'kn','nav.documents','ನೌಕರ ದಾಖಲೆಗಳು','manual',1,NULL,'2026-11-30 06:52:00.904','2026-11-30 06:52:00.904'),(7,'kn','nav.scan','QR ಕೋಡ್ ಸ್ಕ್ಯಾನರ್','manual',1,NULL,'2026-11-30 06:52:00.907','2026-11-30 06:52:00.907'),(8,'kn','nav.qrCards','ನೌಕರ QR ಕಾರ್ಡ್‌ಗಳು','manual',1,NULL,'2026-11-30 06:52:00.909','2026-11-30 06:52:00.909'),(9,'kn','nav.reports','ವರದಿಗಳು ಮತ್ತು ರಫ್ತು','manual',1,NULL,'2026-11-30 06:52:00.912','2026-11-30 06:52:00.912'),(10,'kn','nav.org','ಇಲಾಖೆಗಳು ಮತ್ತು ವಿಭಾಗಗಳು','manual',1,NULL,'2026-11-30 06:52:00.916','2026-11-30 06:52:00.916'),(11,'kn','nav.locations','ಸ್ಥಳಗಳು','manual',1,NULL,'2026-11-30 06:52:00.919','2026-11-30 06:52:00.919'),(12,'kn','nav.notifications','ಅಧಿಸೂಚನೆಗಳು','manual',1,NULL,'2026-11-30 06:52:00.922','2026-11-30 06:52:00.922'),(13,'kn','nav.users','ಬಳಕೆದಾರ ನಿರ್ವಹಣೆ','manual',1,NULL,'2026-11-30 06:52:00.925','2026-11-30 06:52:00.925'),(14,'kn','nav.audit','ಆಡಿಟ್ ದಾಖಲೆಗಳು','manual',1,NULL,'2026-11-30 06:52:00.929','2026-11-30 06:52:00.929'),(15,'kn','nav.settings','ಸಿಸ್ಟಂ ಸೆಟ್ಟಿಂಗ್‌ಗಳು','manual',1,NULL,'2026-11-30 06:52:00.934','2026-11-30 06:52:00.934'),(16,'kn','header.employeeManagement','ನೌಕರ ನಿರ್ವಹಣೆ','manual',1,NULL,'2026-11-30 06:52:00.938','2026-11-30 06:52:00.938'),(17,'kn','action.save','ಉಳಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.942','2026-11-30 06:52:00.942'),(18,'kn','action.cancel','ರದ್ದುಮಾಡಿ','manual',1,NULL,'2026-11-30 06:52:00.948','2026-11-30 06:52:00.948'),(19,'kn','action.delete','ಅಳಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.953','2026-11-30 06:52:00.953'),(20,'kn','action.edit','ಸಂಪಾದಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.956','2026-11-30 06:52:00.956'),(21,'kn','action.add','ಸೇರಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.960','2026-11-30 06:52:00.960'),(22,'kn','action.search','ಹುಡುಕಿ','manual',1,NULL,'2026-11-30 06:52:00.962','2026-11-30 06:52:00.962'),(23,'kn','action.previous','ಹಿಂದೆ','manual',1,NULL,'2026-11-30 06:52:00.965','2026-11-30 06:52:00.965'),(24,'kn','action.next','ಮುಂದುವರಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.970','2026-11-30 06:52:00.970'),(25,'kn','action.submit','ಸಲ್ಲಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.973','2026-11-30 06:52:00.973'),(26,'kn','action.close','ಮುಚ್ಚಿ','manual',1,NULL,'2026-11-30 06:52:00.977','2026-11-30 06:52:00.977'),(27,'kn','action.changePassword','ಪಾಸ್‌ವರ್ಡ್ ಬದಲಾಯಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.982','2026-11-30 06:52:00.982'),(28,'kn','action.signOut','ನಿರ್ಗಮಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.985','2026-11-30 06:52:00.985'),(29,'kn','action.activate','ಸಕ್ರಿಯಗೊಳಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.988','2026-11-30 06:52:00.988'),(30,'kn','action.deactivate','ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.991','2026-11-30 06:52:00.991'),(31,'kn','action.transfer','ನೌಕರ ವರ್ಗಾವಣೆ','manual',1,NULL,'2026-11-30 06:52:00.995','2026-11-30 06:52:00.995'),(32,'kn','action.clear','ಅಳಿಸಿ','manual',1,NULL,'2026-11-30 06:52:00.998','2026-11-30 06:52:00.998'),(33,'kn','action.startOver','ಮತ್ತೆ ಪ್ರಾರಂಭಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.001','2026-11-30 06:52:01.001'),(34,'kn','action.remove','ತೆಗೆದುಹಾಕಿ','manual',1,NULL,'2026-11-30 06:52:01.004','2026-11-30 06:52:01.004'),(35,'kn','language.label','ಭಾಷೆ','manual',1,NULL,'2026-11-30 06:52:01.008','2026-11-30 06:52:01.008'),(36,'kn','language.english','English','manual',1,NULL,'2026-11-30 06:52:01.011','2026-11-30 06:52:01.011'),(37,'kn','language.kannada','ಕನ್ನಡ','manual',1,NULL,'2026-11-30 06:52:01.015','2026-11-30 06:52:01.015'),(38,'kn','language.switched','ಭಾಷೆ ಬದಲಾಯಿಸಲಾಗಿದೆ','manual',1,NULL,'2026-11-30 06:52:01.018','2026-11-30 06:52:01.018'),(39,'kn','common.optional','(ಐಚ್ಛಿಕ)','manual',1,NULL,'2026-11-30 06:52:01.021','2026-11-30 06:52:01.021'),(40,'kn','common.required','ಈ ಮಾಹಿತಿ ಅಗತ್ಯವಿದೆ','manual',1,NULL,'2026-11-30 06:52:01.024','2026-11-30 06:52:01.024'),(41,'kn','common.loading','ಲೋಡ್ ಆಗುತ್ತಿದೆ…','manual',1,NULL,'2026-11-30 06:52:01.029','2026-11-30 06:52:01.029'),(42,'kn','common.noResults','ಹೊಂದಿಕೆಯಾಗುವ ದಾಖಲೆಗಳಿಲ್ಲ','manual',1,NULL,'2026-11-30 06:52:01.032','2026-11-30 06:52:01.032'),(43,'kn','common.select','ಆಯ್ಕೆಮಾಡಿ','manual',1,NULL,'2026-11-30 06:52:01.035','2026-11-30 06:52:01.035'),(44,'kn','common.active','ಸಕ್ರಿಯ','manual',1,NULL,'2026-11-30 06:52:01.038','2026-11-30 06:52:01.038'),(45,'kn','common.inactive','ನಿಷ್ಕ್ರಿಯ','manual',1,NULL,'2026-11-30 06:52:01.042','2026-11-30 06:52:01.042'),(46,'kn','common.employee','ನೌಕರ','manual',1,NULL,'2026-11-30 06:52:01.046','2026-11-30 06:52:01.046'),(47,'kn','common.employees','ನೌಕರರು','manual',1,NULL,'2026-11-30 06:52:01.050','2026-11-30 06:52:01.050'),(48,'kn','common.section','ವಿಭಾಗ','manual',1,NULL,'2026-11-30 06:52:01.054','2026-11-30 06:52:01.054'),(49,'kn','common.sections','ವಿಭಾಗಗಳು','manual',1,NULL,'2026-11-30 06:52:01.060','2026-11-30 06:52:01.060'),(50,'kn','common.all','ಎಲ್ಲಾ','manual',1,NULL,'2026-11-30 06:52:01.065','2026-11-30 06:52:01.065'),(51,'kn','common.actions','ಕ್ರಿಯೆಗಳು','manual',1,NULL,'2026-11-30 06:52:01.068','2026-11-30 06:52:01.068'),(52,'kn','common.status','ಸ್ಥಿತಿ','manual',1,NULL,'2026-11-30 06:52:01.071','2026-11-30 06:52:01.071'),(53,'kn','common.name','ಹೆಸರು','manual',1,NULL,'2026-11-30 06:52:01.075','2026-11-30 06:52:01.075'),(54,'kn','login.title','ಎಚ್‌ಆರ್ / ನಿರ್ವಾಹಕ ಲಾಗಿನ್','manual',1,NULL,'2026-11-30 06:52:01.079','2026-11-30 06:52:01.079'),(55,'kn','login.subtitle','ನಿಮ್ಮ ಸಿಸ್ಟಂ ನಿರ್ವಾಹಕರು ನೀಡಿದ ರುಜುವಾತುಗಳೊಂದಿಗೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.','manual',1,NULL,'2026-11-30 06:52:01.082','2026-11-30 06:52:01.082'),(56,'kn','login.email','ಇಮೇಲ್ ವಿಳಾಸ','manual',1,NULL,'2026-11-30 06:52:01.086','2026-11-30 06:52:01.086'),(57,'kn','login.password','ಪಾಸ್‌ವರ್ಡ್','manual',1,NULL,'2026-11-30 06:52:01.089','2026-11-30 06:52:01.089'),(58,'kn','login.signIn','ಸೈನ್ ಇನ್','manual',1,NULL,'2026-11-30 06:52:01.092','2026-11-30 06:52:01.092'),(59,'kn','login.register','ಹೊಸ ನೌಕರರೇ? ಇಲ್ಲಿ ನೋಂದಣಿ ಮಾಡಿ','manual',1,NULL,'2026-11-30 06:52:01.096','2026-11-30 06:52:01.096'),(60,'kn','login.heroTitle','ನೌಕರ ದಾಖಲೆಗಳು, ಪ್ರಮಾಣಪತ್ರಗಳು ಮತ್ತು ಗುರುತು — ಒಂದೇ ಸುರಕ್ಷಿತ ಸ್ಥಳದಲ್ಲಿ.','manual',1,NULL,'2026-11-30 06:52:01.100','2026-11-30 06:52:01.100'),(61,'kn','login.heroBody','ನೋಂದಣಿಗಳನ್ನು ಅನುಮೋದಿಸಿ, ನೌಕರ ಐಡಿ ಮತ್ತು QR ಗುರುತಿನ ಚೀಟಿಗಳನ್ನು ನೀಡಿ, ಪ್ರತಿ ದಾಖಲೆಯನ್ನು ಪರಿಶೀಲಿಸಿ ಸುರಕ್ಷಿತವಾಗಿ ಉಳಿಸಿ.','manual',1,NULL,'2026-11-30 06:52:01.104','2026-11-30 06:52:01.104'),(62,'kn','login.authorized','ಅಧಿಕೃತ ಸಿಬ್ಬಂದಿಗೆ ಮಾತ್ರ. ಎಲ್ಲಾ ಚಟುವಟಿಕೆಗಳು ದಾಖಲಾಗುತ್ತವೆ.','manual',1,NULL,'2026-11-30 06:52:01.109','2026-11-30 06:52:01.109'),(63,'kn','login.invalid','ಸರಿಯಾದ ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ನಮೂದಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.113','2026-11-30 06:52:01.113'),(64,'kn','login.failed','ಸೈನ್ ಇನ್ ವಿಫಲವಾಗಿದೆ. ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಪರಿಶೀಲಿಸಿ.','manual',1,NULL,'2026-11-30 06:52:01.118','2026-11-30 06:52:01.118'),(65,'kn','login.signInCta','ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ಗೆ ಸೈನ್ ಇನ್ ಮಾಡಿ','manual',1,NULL,'2026-11-30 06:52:01.121','2026-11-30 06:52:01.121'),(66,'kn','login.employeeSelfRegistration','ನೌಕರ ಸ್ವಯಂ ನೋಂದಣಿ','manual',1,NULL,'2026-11-30 06:52:01.125','2026-11-30 06:52:01.125'),(67,'kn','login.registrationNote','ನೌಕರರಿಗೆ ಬಳಕೆದಾರ ಹೆಸರು ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಅಗತ್ಯವಿಲ್ಲ. ಪ್ರತಿ ನೋಂದಣಿಯನ್ನು ಎಚ್‌ಆರ್ ಪರಿಶೀಲಿಸುತ್ತಾರೆ.','manual',1,NULL,'2026-11-30 06:52:01.128','2026-11-30 06:52:01.128'),(68,'kn','login.showPassword','ಪಾಸ್‌ವರ್ಡ್ ತೋರಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.131','2026-11-30 06:52:01.131'),(69,'kn','login.hidePassword','ಪಾಸ್‌ವರ್ಡ್ ಮರೆಮಾಡಿ','manual',1,NULL,'2026-11-30 06:52:01.135','2026-11-30 06:52:01.135'),(70,'kn','login.networkError','ಸರ್ವರ್‌ನ್ನು ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.','manual',1,NULL,'2026-11-30 06:52:01.140','2026-11-30 06:52:01.140'),(71,'kn','login.demoTitle','ಪಾತ್ರದ ಪ್ರಕಾರ ಡೆಮೊ ಲಾಗಿನ್‌ಗಳು','manual',1,NULL,'2026-11-30 06:52:01.145','2026-11-30 06:52:01.145'),(72,'kn','login.demoHint','ರುಜುವಾತುಗಳನ್ನು ತುಂಬಲು ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ, ನಂತರ ಸೈನ್ ಇನ್ ಮಾಡಿ.','manual',1,NULL,'2026-11-30 06:52:01.151','2026-11-30 06:52:01.151'),(73,'kn','login.demoUse','ಬಳಸಿ','manual',1,NULL,'2026-11-30 06:52:01.156','2026-11-30 06:52:01.156'),(74,'kn','login.demoNote','ಡೀಫಾಲ್ಟ್ ಸೀಡ್ ರುಜುವಾತುಗಳು. ಮೊದಲ ಸೈನ್ ಇನ್ ನಂತರ ಪ್ರತಿ ಪಾಸ್‌ವರ್ಡ್ ಬದಲಾಯಿಸಿ ಮತ್ತು ಉತ್ಪಾದನೆಯಲ್ಲಿ SHOW_DEMO_LOGIN=false ಇರಿಸಿ.','manual',1,NULL,'2026-11-30 06:52:01.160','2026-11-30 06:52:01.160'),(75,'kn','login.roleSuperAdmin','ಸೂಪರ್ ಅಡ್ಮಿನ್','manual',1,NULL,'2026-11-30 06:52:01.163','2026-11-30 06:52:01.163'),(76,'kn','login.roleHrAdmin','ಎಚ್‌ಆರ್ ಅಡ್ಮಿನ್','manual',1,NULL,'2026-11-30 06:52:01.169','2026-11-30 06:52:01.169'),(77,'kn','login.demoSuperAdminAccess','ಪೂರ್ಣ ಪ್ರವೇಶ: ಬಳಕೆದಾರರು, ಮಾಸ್ಟರ್, ಆಡಿಟ್ ದಾಖಲೆಗಳು ಮತ್ತು ಸೆಟ್ಟಿಂಗ್‌ಗಳು','manual',1,NULL,'2026-11-30 06:52:01.173','2026-11-30 06:52:01.173'),(78,'kn','login.demoHrAdminAccess','ನೌಕರರು, ಅನುಮೋದನೆಗಳು, ದಾಖಲೆಗಳು ಮತ್ತು ರಫ್ತುಗಳು','manual',1,NULL,'2026-11-30 06:52:01.177','2026-11-30 06:52:01.177'),(79,'kn','register.title','ಹೊಸ ನೌಕರ ನೋಂದಣಿ','manual',1,NULL,'2026-11-30 06:52:01.183','2026-11-30 06:52:01.183'),(80,'kn','register.subtitle','ಕೆಳಗಿನ ವಿಭಾಗಗಳನ್ನು ಪೂರ್ಣಗೊಳಿಸಿ. ಬಳಕೆದಾರ ಹೆಸರು ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಅಗತ್ಯವಿಲ್ಲ — ಎಚ್‌ಆರ್ ನಿಮ್ಮ ಮಾಹಿತಿಯನ್ನು ಪರಿಶೀಲಿಸಿ ನೌಕರ ಐಡಿ ಮತ್ತು QR ಗುರುತಿನ ಚೀಟಿ ನೀಡುತ್ತಾರೆ.','manual',1,NULL,'2026-11-30 06:52:01.187','2026-11-30 06:52:01.187'),(81,'kn','register.note','ನಿಮ್ಮ ಮಾಹಿತಿಯನ್ನು ಉದ್ಯೋಗ ದಾಖಲೆಗಳಿಗೆ ಮಾತ್ರ ಬಳಸಲಾಗುತ್ತದೆ.','manual',1,NULL,'2026-11-30 06:52:01.191','2026-11-30 06:52:01.191'),(82,'kn','register.success','ನೋಂದಣಿ ಸಲ್ಲಿಸಲಾಗಿದೆ','manual',1,NULL,'2026-11-30 06:52:01.194','2026-11-30 06:52:01.194'),(83,'kn','register.successBody','ನಿಮ್ಮ ಮಾಹಿತಿ ಈಗ ಎಚ್‌ಆರ್ ಪರಿಶೀಲನೆಗೆ ಬಾಕಿ ಇದೆ.','manual',1,NULL,'2026-11-30 06:52:01.198','2026-11-30 06:52:01.198'),(84,'kn','register.reference','ನೋಂದಣಿ ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ','manual',1,NULL,'2026-11-30 06:52:01.203','2026-11-30 06:52:01.203'),(85,'kn','register.another','ಇನ್ನೊಬ್ಬ ನೌಕರರನ್ನು ನೋಂದಣಿ ಮಾಡಿ','manual',1,NULL,'2026-11-30 06:52:01.207','2026-11-30 06:52:01.207'),(86,'kn','register.goToLogin','ಎಚ್‌ಆರ್ ಲಾಗಿನ್‌ಗೆ ಹೋಗಿ','manual',1,NULL,'2026-11-30 06:52:01.212','2026-11-30 06:52:01.212'),(87,'kn','register.selfRegistration','ನೌಕರ ಸ್ವಯಂ ನೋಂದಣಿ','manual',1,NULL,'2026-11-30 06:52:01.217','2026-11-30 06:52:01.217'),(88,'kn','register.hrLogin','ಎಚ್‌ಆರ್ ಲಾಗಿನ್','manual',1,NULL,'2026-11-30 06:52:01.222','2026-11-30 06:52:01.222'),(89,'kn','registration.step.personal','ವೈಯಕ್ತಿಕ ಮಾಹಿತಿ','manual',1,NULL,'2026-11-30 06:52:01.227','2026-11-30 06:52:01.227'),(90,'kn','registration.step.personalDesc','ಗುರುತು, ಕುಟುಂಬ ಮತ್ತು ಭಾವಚಿತ್ರ','manual',1,NULL,'2026-11-30 06:52:01.232','2026-11-30 06:52:01.232'),(91,'kn','registration.step.contact','ಸಂಪರ್ಕ ಮಾಹಿತಿ','manual',1,NULL,'2026-11-30 06:52:01.237','2026-11-30 06:52:01.237'),(92,'kn','registration.step.contactDesc','ಮೊಬೈಲ್, ಇಮೇಲ್ ಮತ್ತು ತುರ್ತು ಸಂಪರ್ಕ','manual',1,NULL,'2026-11-30 06:52:01.243','2026-11-30 06:52:01.243'),(93,'kn','registration.step.permanent','ಶಾಶ್ವತ ವಿಳಾಸ','manual',1,NULL,'2026-11-30 06:52:01.249','2026-11-30 06:52:01.249'),(94,'kn','registration.step.permanentDesc','ನಿಮ್ಮ ಸ್ವಂತ / ಶಾಶ್ವತ ನಿವಾಸ','manual',1,NULL,'2026-11-30 06:52:01.254','2026-11-30 06:52:01.254'),(95,'kn','registration.step.present','ಪ್ರಸ್ತುತ ವಿಳಾಸ','manual',1,NULL,'2026-11-30 06:52:01.259','2026-11-30 06:52:01.259'),(96,'kn','registration.step.presentDesc','ನೀವು ಈಗ ವಾಸಿಸುವ ಸ್ಥಳ','manual',1,NULL,'2026-11-30 06:52:01.263','2026-11-30 06:52:01.263'),(97,'kn','registration.step.employment','ಉದ್ಯೋಗ ಮಾಹಿತಿ','manual',1,NULL,'2026-11-30 06:52:01.268','2026-11-30 06:52:01.268'),(98,'kn','registration.step.employmentDesc','ಹುದ್ದೆ, ವ್ಯವಸ್ಥಾಪಕ ಮತ್ತು ಸೇರ್ಪಡೆ ವಿವರಗಳು','manual',1,NULL,'2026-11-30 06:52:01.272','2026-11-30 06:52:01.272'),(99,'kn','registration.step.assignment','ಇಲಾಖೆ ಮತ್ತು ವಿಭಾಗ','manual',1,NULL,'2026-11-30 06:52:01.277','2026-11-30 06:52:01.277'),(100,'kn','registration.step.assignmentDesc','ಶಾಖೆ, ಮಹಡಿ ಮತ್ತು ಸಂಸ್ಥಾ ಘಟಕ','manual',1,NULL,'2026-11-30 06:52:01.281','2026-11-30 06:52:01.281'),(101,'kn','registration.step.documents','ದಾಖಲೆಗಳು ಮತ್ತು ಪರಿಶೀಲನೆ','manual',1,NULL,'2026-11-30 06:52:01.285','2026-11-30 06:52:01.285'),(102,'kn','registration.step.documentsDesc','ಗುರುತಿನ ಚೀಟಿ, ಬ್ಯಾಂಕ್ ಮತ್ತು ಘೋಷಣೆ','manual',1,NULL,'2026-11-30 06:52:01.291','2026-11-30 06:52:01.291'),(103,'kn','registration.step.additional','ಹೆಚ್ಚುವರಿ ಮಾಹಿತಿ','manual',1,NULL,'2026-11-30 06:52:01.298','2026-11-30 06:52:01.298'),(104,'kn','registration.step.additionalDesc','ಶಿಕ್ಷಣ, ಅನುಭವ ಮತ್ತು ಕೌಶಲ್ಯಗಳು','manual',1,NULL,'2026-11-30 06:52:01.302','2026-11-30 06:52:01.302'),(105,'kn','registration.step.review','ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಸಲ್ಲಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.307','2026-11-30 06:52:01.307'),(106,'kn','registration.step.reviewDesc','ಸಲ್ಲಿಸುವ ಮೊದಲು ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.310','2026-11-30 06:52:01.310'),(107,'kn','registration.section','ವಿಭಾಗ','manual',1,NULL,'2026-11-30 06:52:01.313','2026-11-30 06:52:01.313'),(108,'kn','registration.of','/','manual',1,NULL,'2026-11-30 06:52:01.316','2026-11-30 06:52:01.316'),(109,'kn','registration.complete','ಪೂರ್ಣಗೊಂಡಿದೆ','manual',1,NULL,'2026-11-30 06:52:01.320','2026-11-30 06:52:01.320'),(110,'kn','registration.mandatoryHint','* ಗುರುತಿಸಲಾದ ಕ್ಷೇತ್ರಗಳು ಕಡ್ಡಾಯ.','manual',1,NULL,'2026-11-30 06:52:01.322','2026-11-30 06:52:01.322'),(111,'kn','registration.fullName','ನೌಕರರ ಪೂರ್ಣ ಹೆಸರು','manual',1,NULL,'2026-11-30 06:52:01.325','2026-11-30 06:52:01.325'),(112,'kn','registration.fullNamePlaceholder','ಆಧಾರ್ / ಅಧಿಕೃತ ದಾಖಲೆಗಳ ಪ್ರಕಾರ','manual',1,NULL,'2026-11-30 06:52:01.328','2026-11-30 06:52:01.328'),(113,'kn','registration.fatherName','ತಂದೆಯ ಹೆಸರು','manual',1,NULL,'2026-11-30 06:52:01.331','2026-11-30 06:52:01.331'),(114,'kn','registration.motherName','ತಾಯಿಯ ಹೆಸರು','manual',1,NULL,'2026-11-30 06:52:01.334','2026-11-30 06:52:01.334'),(115,'kn','registration.dob','ಜನನ ದಿನಾಂಕ','manual',1,NULL,'2026-11-30 06:52:01.338','2026-11-30 06:52:01.338'),(116,'kn','registration.gender','ಲಿಂಗ','manual',1,NULL,'2026-11-30 06:52:01.341','2026-11-30 06:52:01.341'),(117,'kn','registration.mobile','ಮೊಬೈಲ್ ಸಂಖ್ಯೆ','manual',1,NULL,'2026-11-30 06:52:01.344','2026-11-30 06:52:01.344'),(118,'kn','registration.altMobile','ಪರ್ಯಾಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ','manual',1,NULL,'2026-11-30 06:52:01.347','2026-11-30 06:52:01.347'),(119,'kn','registration.email','ಇಮೇಲ್ ವಿಳಾಸ','manual',1,NULL,'2026-11-30 06:52:01.353','2026-11-30 06:52:01.353'),(120,'kn','registration.bloodGroup','ರಕ್ತದ ಗುಂಪು','manual',1,NULL,'2026-11-30 06:52:01.356','2026-11-30 06:52:01.356'),(121,'kn','registration.maritalStatus','ವೈವಾಹಿಕ ಸ್ಥಿತಿ','manual',1,NULL,'2026-11-30 06:52:01.359','2026-11-30 06:52:01.359'),(122,'kn','registration.photo','ನೌಕರರ ಭಾವಚಿತ್ರ','manual',1,NULL,'2026-11-30 06:52:01.362','2026-11-30 06:52:01.362'),(123,'kn','registration.photoHint','JPG, JPEG, PNG ಅಥವಾ WEBP · ಗರಿಷ್ಠ 15 MB · ಪಾಸ್‌ಪೋರ್ಟ್ ಗಾತ್ರದ ಫೋಟೋ ಸೂಕ್ತ.','manual',1,NULL,'2026-11-30 06:52:01.365','2026-11-30 06:52:01.365'),(124,'kn','registration.emergencyName','ಸಂಪರ್ಕ ವ್ಯಕ್ತಿಯ ಹೆಸರು','manual',1,NULL,'2026-11-30 06:52:01.369','2026-11-30 06:52:01.369'),(125,'kn','registration.emergencyPhone','ಸಂಪರ್ಕ ಸಂಖ್ಯೆ','manual',1,NULL,'2026-11-30 06:52:01.372','2026-11-30 06:52:01.372'),(126,'kn','registration.emergencyRelation','ಸಂಬಂಧ','manual',1,NULL,'2026-11-30 06:52:01.375','2026-11-30 06:52:01.375'),(127,'kn','registration.emergencyTitle','ತುರ್ತು ಸಂಪರ್ಕ','manual',1,NULL,'2026-11-30 06:52:01.378','2026-11-30 06:52:01.378'),(128,'kn','registration.store','ಶಾಖೆ / ಅಂಗಡಿ','manual',1,NULL,'2026-11-30 06:52:01.382','2026-11-30 06:52:01.382'),(129,'kn','registration.floor','ಮಹಡಿ','manual',1,NULL,'2026-11-30 06:52:01.387','2026-11-30 06:52:01.387'),(130,'kn','registration.department','ಇಲಾಖೆ','manual',1,NULL,'2026-11-30 06:52:01.392','2026-11-30 06:52:01.392'),(131,'kn','registration.sectionField','ವಿಭಾಗ','manual',1,NULL,'2026-11-30 06:52:01.396','2026-11-30 06:52:01.396'),(132,'kn','registration.subsection','ಉಪವಿಭಾಗ','manual',1,NULL,'2026-11-30 06:52:01.399','2026-11-30 06:52:01.399'),(133,'kn','registration.designation','ಹುದ್ದೆ / ನೌಕರ ಪಾತ್ರ','manual',1,NULL,'2026-11-30 06:52:01.402','2026-11-30 06:52:01.402'),(134,'kn','registration.manager','ವರದಿ ಮಾಡುವ ವ್ಯವಸ್ಥಾಪಕ','manual',1,NULL,'2026-11-30 06:52:01.404','2026-11-30 06:52:01.404'),(135,'kn','registration.employmentType','ಉದ್ಯೋಗ ಪ್ರಕಾರ','manual',1,NULL,'2026-11-30 06:52:01.407','2026-11-30 06:52:01.407'),(136,'kn','registration.joiningDate','ಸೇರ್ಪಡೆ ದಿನಾಂಕ','manual',1,NULL,'2026-11-30 06:52:01.410','2026-11-30 06:52:01.410'),(137,'kn','registration.employeeCode','ನೌಕರ ಐಡಿ','manual',1,NULL,'2026-11-30 06:52:01.414','2026-11-30 06:52:01.414'),(138,'kn','registration.employeeCodeHint','ಐಚ್ಛಿಕ. ಖಾಲಿ ಬಿಟ್ಟರೆ ಸ್ವಯಂ ರಚನೆಯಾಗುತ್ತದೆ (BSC0001, BSC0002...).','manual',1,NULL,'2026-11-30 06:52:01.417','2026-11-30 06:52:01.417'),(139,'kn','registration.employeeIdHint','ನೌಕರ ಐಡಿ ಖಾಲಿ ಬಿಟ್ಟರೆ ಅನುಮೋದನೆಯ ಸಮಯದಲ್ಲಿ ಸ್ವಯಂ ರಚನೆಯಾಗುತ್ತದೆ, ಅಥವಾ ಸ್ಥಳಾಂತರಕ್ಕಾಗಿ ಇರುವ ಐಡಿ ನಮೂದಿಸಿ.','manual',1,NULL,'2026-11-30 06:52:01.420','2026-11-30 06:52:01.420'),(140,'kn','registration.aadhaar','ಆಧಾರ್ ಸಂಖ್ಯೆ','manual',1,NULL,'2026-11-30 06:52:01.423','2026-11-30 06:52:01.423'),(141,'kn','registration.pan','ಪ್ಯಾನ್ ಸಂಖ್ಯೆ','manual',1,NULL,'2026-11-30 06:52:01.427','2026-11-30 06:52:01.427'),(142,'kn','registration.bankName','ಬ್ಯಾಂಕ್ ಹೆಸರು','manual',1,NULL,'2026-11-30 06:52:01.430','2026-11-30 06:52:01.430'),(143,'kn','registration.accountHolder','ಖಾತೆದಾರರ ಹೆಸರು','manual',1,NULL,'2026-11-30 06:52:01.434','2026-11-30 06:52:01.434'),(144,'kn','registration.accountNumber','ಖಾತೆ ಸಂಖ್ಯೆ','manual',1,NULL,'2026-11-30 06:52:01.437','2026-11-30 06:52:01.437'),(145,'kn','registration.ifsc','IFSC ಕೋಡ್','manual',1,NULL,'2026-11-30 06:52:01.440','2026-11-30 06:52:01.440'),(146,'kn','registration.branch','ಶಾಖೆ','manual',1,NULL,'2026-11-30 06:52:01.442','2026-11-30 06:52:01.442'),(147,'kn','registration.qualification','ಅತ್ಯುನ್ನತ ವಿದ್ಯಾರ್ಹತೆ','manual',1,NULL,'2026-11-30 06:52:01.445','2026-11-30 06:52:01.445'),(148,'kn','registration.totalExperience','ಒಟ್ಟು ಅನುಭವ','manual',1,NULL,'2026-11-30 06:52:01.448','2026-11-30 06:52:01.448'),(149,'kn','registration.previousCompany','ಹಿಂದಿನ ಕಂಪನಿ','manual',1,NULL,'2026-11-30 06:52:01.451','2026-11-30 06:52:01.451'),(150,'kn','registration.previousExperience','ಹಿಂದಿನ ಕೆಲಸದ ಅನುಭವ','manual',1,NULL,'2026-11-30 06:52:01.454','2026-11-30 06:52:01.454'),(151,'kn','registration.educationDetails','ಶಿಕ್ಷಣ ವಿವರಗಳು','manual',1,NULL,'2026-11-30 06:52:01.457','2026-11-30 06:52:01.457'),(152,'kn','registration.skills','ಕೌಶಲ್ಯಗಳು','manual',1,NULL,'2026-11-30 06:52:01.460','2026-11-30 06:52:01.460'),(153,'kn','registration.declaration','ಘೋಷಣೆ','manual',1,NULL,'2026-11-30 06:52:01.463','2026-11-30 06:52:01.463'),(154,'kn','registration.declarationText','ನೀಡಿದ ಮಾಹಿತಿ ಸತ್ಯ ಮತ್ತು ಸರಿಯಾಗಿದೆ ಎಂದು ನಾನು ದೃಢೀಕರಿಸುತ್ತೇನೆ, ಮತ್ತು ಉದ್ಯೋಗ ದಾಖಲೆಗಳಿಗಾಗಿ ಈ ವಿವರಗಳನ್ನು ಉಳಿಸಲು BSC ಟೆಕ್ಸ್‌ಟೈಲ್ಸ್‌ಗೆ ಅನುಮತಿ ನೀಡುತ್ತೇನೆ.','manual',1,NULL,'2026-11-30 06:52:01.465','2026-11-30 06:52:01.465'),(155,'kn','registration.submitting','ನೋಂದಣಿ ಸಲ್ಲಿಸಲಾಗುತ್ತಿದೆ','manual',1,NULL,'2026-11-30 06:52:01.468','2026-11-30 06:52:01.468'),(156,'kn','registration.submitDisabled','ಸಲ್ಲಿಸಲು ಘೋಷಣೆಗೆ ಟಿಕ್ ಮಾಡಿ.','manual',1,NULL,'2026-11-30 06:52:01.471','2026-11-30 06:52:01.471'),(157,'kn','registration.confidential','ಗೋಪ್ಯ: ಆಧಾರ್, ಪ್ಯಾನ್ ಮತ್ತು ಬ್ಯಾಂಕ್ ಖಾತೆ ವಿವರಗಳನ್ನು ಎನ್‌ಕ್ರಿಪ್ಟ್ ಮಾಡಿ ಸಂಗ್ರಹಿಸಲಾಗುತ್ತದೆ; ಅಧಿಕೃತ ಎಚ್‌ಆರ್ ನಿರ್ವಾಹಕರಿಗೆ ಮಾತ್ರ ಕಾಣುತ್ತದೆ.','manual',1,NULL,'2026-11-30 06:52:01.476','2026-11-30 06:52:01.476'),(158,'kn','registration.reviewNote','ಸಲ್ಲಿಸುವ ಮೊದಲು ಪ್ರತಿ ವಿಭಾಗವನ್ನು ಪರಿಶೀಲಿಸಿ. ಯಾವುದೇ ಕ್ಷೇತ್ರವನ್ನು ಸರಿಪಡಿಸಲು ಹಿಂದೆ ಹೋಗಬಹುದು.','manual',1,NULL,'2026-11-30 06:52:01.478','2026-11-30 06:52:01.478'),(159,'kn','registration.duplicate','ಈ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ನೌಕರ ಅಥವಾ ಬಾಕಿ ನೋಂದಣಿ ಈಗಾಗಲೇ ಇದೆ. ಸರಿಪಡಿಸಲು ಎಚ್‌ಆರ್ ಸಂಪರ್ಕಿಸಿ.','manual',1,NULL,'2026-11-30 06:52:01.483','2026-11-30 06:52:01.483'),(160,'kn','registration.draftRestored','ನೀವು ಹಿಂದೆ ನಮೂದಿಸಿದ ವಿವರಗಳನ್ನು ಮರುಸ್ಥಾಪಿಸಲಾಗಿದೆ. ಸುರಕ್ಷತೆಗಾಗಿ ಭಾವಚಿತ್ರವನ್ನು ಮತ್ತೆ ಆಯ್ಕೆಮಾಡಿ.','manual',1,NULL,'2026-11-30 06:52:01.486','2026-11-30 06:52:01.486'),(161,'kn','registration.employeeIdNote','ನಿಮ್ಮ ನೌಕರ ಐಡಿಯನ್ನು ಪರಿಶೀಲನೆಯ ನಂತರ ಎಚ್‌ಆರ್ ರಚಿಸುತ್ತಾರೆ ಮತ್ತು ಗುರುತಿನ ಚೀಟಿಯಲ್ಲಿ ಮುದ್ರಿಸಲಾಗುತ್ತದೆ.','manual',1,NULL,'2026-11-30 06:52:01.490','2026-11-30 06:52:01.490'),(162,'kn','registration.required','ಅಗತ್ಯ','manual',1,NULL,'2026-11-30 06:52:01.493','2026-11-30 06:52:01.493'),(163,'kn','registration.editSection','ಸಂಪಾದಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.496','2026-11-30 06:52:01.496'),(164,'kn','address.permanentTitle','ಶಾಶ್ವತ ವಿಳಾಸ','manual',1,NULL,'2026-11-30 06:52:01.500','2026-11-30 06:52:01.500'),(165,'kn','address.permanentHint','ಅಧಿಕೃತ ದಾಖಲೆಗಳ ಪ್ರಕಾರ ನಿಮ್ಮ ಸ್ವಂತ ಅಥವಾ ಶಾಶ್ವತ ನಿವಾಸ.','manual',1,NULL,'2026-11-30 06:52:01.503','2026-11-30 06:52:01.503'),(166,'kn','address.presentTitle','ಪ್ರಸ್ತುತ ವಿಳಾಸ','manual',1,NULL,'2026-11-30 06:52:01.507','2026-11-30 06:52:01.507'),(167,'kn','address.presentHint','ನೀವು ಈಗ ವಾಸಿಸುತ್ತಿರುವ ವಿಳಾಸ.','manual',1,NULL,'2026-11-30 06:52:01.511','2026-11-30 06:52:01.511'),(168,'kn','address.search','ವಿಳಾಸ ಹುಡುಕಿ','manual',1,NULL,'2026-11-30 06:52:01.514','2026-11-30 06:52:01.514'),(169,'kn','address.searchPlaceholder','ಮನೆ, ರಸ್ತೆ, ಪ್ರದೇಶ, ನಗರ ಅಥವಾ ಪಿನ್ ಕೋಡ್ ಟೈಪ್ ಮಾಡಿ','manual',1,NULL,'2026-11-30 06:52:01.518','2026-11-30 06:52:01.518'),(170,'kn','address.searching','ವಿಳಾಸಗಳನ್ನು ಹುಡುಕಲಾಗುತ್ತಿದೆ…','manual',1,NULL,'2026-11-30 06:52:01.521','2026-11-30 06:52:01.521'),(171,'kn','address.noResults','ಹೊಂದಿಕೆಯಾಗುವ ವಿಳಾಸಗಳಿಲ್ಲ. ವಿಳಾಸವನ್ನು ಕೈಯಿಂದ ನಮೂದಿಸಬಹುದು.','manual',1,NULL,'2026-11-30 06:52:01.525','2026-11-30 06:52:01.525'),(172,'kn','address.manual','ವಿಳಾಸವನ್ನು ಕೈಯಿಂದ ನಮೂದಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.529','2026-11-30 06:52:01.529'),(173,'kn','address.unavailable','ವಿಳಾಸ ಸೂಚನೆಗಳು ಈಗ ಲಭ್ಯವಿಲ್ಲ. ಪೂರ್ಣ ವಿಳಾಸವನ್ನು ಕೈಯಿಂದ ನಮೂದಿಸಬಹುದು.','manual',1,NULL,'2026-11-30 06:52:01.533','2026-11-30 06:52:01.533'),(174,'kn','address.selected','ವಿಳಾಸ ಆಯ್ಕೆಯಾಗಿ ಕ್ಷೇತ್ರಗಳು ತುಂಬಿವೆ','manual',1,NULL,'2026-11-30 06:52:01.536','2026-11-30 06:52:01.536'),(175,'kn','address.clear','ವಿಳಾಸ ಅಳಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.540','2026-11-30 06:52:01.540'),(176,'kn','address.sameAsPermanent','ಶಾಶ್ವತ ವಿಳಾಸದಂತೆಯೇ','manual',1,NULL,'2026-11-30 06:52:01.543','2026-11-30 06:52:01.543'),(177,'kn','address.synced','ಪ್ರಸ್ತುತ ವಿಳಾಸವು ಶಾಶ್ವತ ವಿಳಾಸದೊಂದಿಗೆ ಸಿಂಕ್ ಆಗಿದೆ.','manual',1,NULL,'2026-11-30 06:52:01.546','2026-11-30 06:52:01.546'),(178,'kn','address.house','ಮನೆ / ಕಟ್ಟಡ ಸಂಖ್ಯೆ','manual',1,NULL,'2026-11-30 06:52:01.549','2026-11-30 06:52:01.549'),(179,'kn','address.street','ರಸ್ತೆಯ ಹೆಸರು','manual',1,NULL,'2026-11-30 06:52:01.553','2026-11-30 06:52:01.553'),(180,'kn','address.area','ಪ್ರದೇಶ / ಸ್ಥಳ','manual',1,NULL,'2026-11-30 06:52:01.556','2026-11-30 06:52:01.556'),(181,'kn','address.village','ಹಳ್ಳಿ / ಪಟ್ಟಣ','manual',1,NULL,'2026-11-30 06:52:01.559','2026-11-30 06:52:01.559'),(182,'kn','address.city','ನಗರ','manual',1,NULL,'2026-11-30 06:52:01.562','2026-11-30 06:52:01.562'),(183,'kn','address.district','ಜಿಲ್ಲೆ','manual',1,NULL,'2026-11-30 06:52:01.566','2026-11-30 06:52:01.566'),(184,'kn','address.state','ರಾಜ್ಯ','manual',1,NULL,'2026-11-30 06:52:01.569','2026-11-30 06:52:01.569'),(185,'kn','address.pincode','ಪಿನ್ ಕೋಡ್','manual',1,NULL,'2026-11-30 06:52:01.573','2026-11-30 06:52:01.573'),(186,'kn','address.country','ದೇಶ','manual',1,NULL,'2026-11-30 06:52:01.577','2026-11-30 06:52:01.577'),(187,'kn','address.latitude','ಅಕ್ಷಾಂಶ','manual',1,NULL,'2026-11-30 06:52:01.581','2026-11-30 06:52:01.581'),(188,'kn','address.longitude','ರೇಖಾಂಶ','manual',1,NULL,'2026-11-30 06:52:01.584','2026-11-30 06:52:01.584'),(189,'kn','address.placeId','Google ಸ್ಥಳ ಐಡಿ','manual',1,NULL,'2026-11-30 06:52:01.587','2026-11-30 06:52:01.587'),(190,'kn','address.required','ಪ್ರಸ್ತುತ ವಿಳಾಸ ನಮೂದಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.591','2026-11-30 06:52:01.591'),(191,'kn','address.selectHint','ವಿಳಾಸ ಕ್ಷೇತ್ರಗಳನ್ನು ಸ್ವಯಂ ತುಂಬಲು ಸೂಚನೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.','manual',1,NULL,'2026-11-30 06:52:01.595','2026-11-30 06:52:01.595'),(192,'kn','address.keyboardHint','↑ ↓ ಮೂವ್‌ಗೆ, Enter ಆಯ್ಕೆಗೆ, Esc ಮುಚ್ಚಲು.','manual',1,NULL,'2026-11-30 06:52:01.600','2026-11-30 06:52:01.600'),(193,'kn','address.placeIdHint','ಪರಿಶೀಲನೆಗಾಗಿ ಸಂಗ್ರಹಿಸಲಾಗುತ್ತದೆ; ಸಾರ್ವಜನಿಕವಾಗಿ ತೋರಿಸುವುದಿಲ್ಲ.','manual',1,NULL,'2026-11-30 06:52:01.603','2026-11-30 06:52:01.603'),(194,'kn','org.title','ಇಲಾಖೆಗಳು ಮತ್ತು ವಿಭಾಗಗಳು','manual',1,NULL,'2026-11-30 06:52:01.607','2026-11-30 06:52:01.607'),(195,'kn','org.subtitle','ನೋಂದಣಿ, ಪ್ರೊಫೈಲ್ ಮತ್ತು ವರದಿಗಳಲ್ಲಿ ಬಳಸುವ ಶಾಖೆ → ಮಹಡಿ → ಇಲಾಖೆ → ವಿಭಾಗ → ಉಪವಿಭಾಗ ರಚನೆ.','manual',1,NULL,'2026-11-30 06:52:01.612','2026-11-30 06:52:01.612'),(196,'kn','org.addDepartment','ಇಲಾಖೆ ಸೇರಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.617','2026-11-30 06:52:01.617'),(197,'kn','org.addSection','ವಿಭಾಗ ಸೇರಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.620','2026-11-30 06:52:01.620'),(198,'kn','org.addSubsection','ಉಪವಿಭಾಗ ಸೇರಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.623','2026-11-30 06:52:01.623'),(199,'kn','org.addFloor','ಮಹಡಿ ಸೇರಿಸಿ','manual',1,NULL,'2026-11-30 06:52:01.627','2026-11-30 06:52:01.627'),(200,'kn','org.search','ಇಲಾಖೆ, ವಿಭಾಗ ಅಥವಾ ಉಪವಿಭಾಗ ಹುಡುಕಿ','manual',1,NULL,'2026-11-30 06:52:01.632','2026-11-30 06:52:01.632'),(201,'kn','org.noMatch','ನಿಮ್ಮ ಹುಡುಕಾಟಕ್ಕೆ ಇಲಾಖೆಗಳಿಲ್ಲ.','manual',1,NULL,'2026-11-30 06:52:01.636','2026-11-30 06:52:01.636'),(202,'kn','org.transferTitle','ನೌಕರ ವರ್ಗಾವಣೆ','manual',1,NULL,'2026-11-30 06:52:01.639','2026-11-30 06:52:01.639'),(203,'kn','org.transferReason','ವರ್ಗಾವಣೆಯ ಕಾರಣ','manual',1,NULL,'2026-11-30 06:52:01.643','2026-11-30 06:52:01.643'),(204,'kn','org.confirmDelete','ಈ ದಾಖಲೆ ಶಾಶ್ವತವಾಗಿ ತೆಗೆದುಹಾಕಲಾಗುತ್ತದೆ. ಬಳಕೆಯಲ್ಲಿರುವ ದಾಖಲೆಗಳನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ.','manual',1,NULL,'2026-11-30 06:52:01.646','2026-11-30 06:52:01.646'),(205,'kn','org.inUse','ಈ ದಾಖಲೆ ಬಳಕೆಯಲ್ಲಿದೆ, ಅಳಿಸಲಾಗುವುದಿಲ್ಲ. ಬದಲಾಗಿ ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ.','manual',1,NULL,'2026-11-30 06:52:01.650','2026-11-30 06:52:01.650'),(206,'kn','org.hierarchy','ಸಂಸ್ಥಾ ರಚನೆ','manual',1,NULL,'2026-11-30 06:52:01.653','2026-11-30 06:52:01.653'),(207,'kn','org.counts','ನೌಕರರ ಎಣಿಕೆ','manual',1,NULL,'2026-11-30 06:52:01.656','2026-11-30 06:52:01.656'),(208,'kn','org.selectDepartment','ಅದರ ವಿಭಾಗಗಳನ್ನು ನೋಡಲು ಇಲಾಖೆ ಆಯ್ಕೆಮಾಡಿ.','manual',1,NULL,'2026-11-30 06:52:01.660','2026-11-30 06:52:01.660'),(209,'kn','org.nameKn','ಹೆಸರು (ಕನ್ನಡ)','manual',1,NULL,'2026-11-30 06:52:01.664','2026-11-30 06:52:01.664'),(210,'kn','org.code','ಕೋಡ್','manual',1,NULL,'2026-11-30 06:52:01.668','2026-11-30 06:52:01.668'),(211,'kn','org.store','ಶಾಖೆ','manual',1,NULL,'2026-11-30 06:52:01.672','2026-11-30 06:52:01.672'),(212,'kn','org.floor','ಮಹಡಿ','manual',1,NULL,'2026-11-30 06:52:01.678','2026-11-30 06:52:01.678'),(213,'kn','org.parentDepartment','ಮೂಲ ಇಲಾಖೆ','manual',1,NULL,'2026-11-30 06:52:01.681','2026-11-30 06:52:01.681'),(214,'kn','org.parentSection','ಮೂಲ ವಿಭಾಗ','manual',1,NULL,'2026-11-30 06:52:01.686','2026-11-30 06:52:01.686'),(215,'kn','org.global','ಎಲ್ಲಾ ಶಾಖೆಗಳು','manual',1,NULL,'2026-11-30 06:52:01.689','2026-11-30 06:52:01.689'),(216,'kn','dashboard.title','ಡ್ಯಾಶ್‌ಬೋರ್ಡ್','manual',1,NULL,'2026-11-30 06:52:01.692','2026-11-30 06:52:01.692'),(219,'kn','dashboard.subtitle','QA ಪರಿವೀರ್ತ ಶೀರ್ಷಿಕೆ','manual',1,1,'2026-12-01 19:10:33.437','2026-12-01 13:40:33.436');
/*!40000 ALTER TABLE `translations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `user_data_scopes`
--

DROP TABLE IF EXISTS `user_data_scopes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_data_scopes` (
  `userId` int NOT NULL,
  `kind` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `refId` int NOT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`userId`,`kind`,`refId`),
  KEY `user_data_scopes_kind_refId_idx` (`kind`,`refId`),
  CONSTRAINT `user_data_scopes_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_data_scopes`
--

LOCK TABLES `user_data_scopes` WRITE;
/*!40000 ALTER TABLE `user_data_scopes` DISABLE KEYS */;
/*!40000 ALTER TABLE `user_data_scopes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `user_module_access`
--

DROP TABLE IF EXISTS `user_module_access`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_module_access` (
  `userId` int NOT NULL,
  `grant` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `effect` enum('GRANT','DENY') COLLATE utf8mb4_unicode_ci NOT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`userId`,`grant`),
  CONSTRAINT `user_module_access_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_module_access`
--

LOCK TABLES `user_module_access` WRITE;
/*!40000 ALTER TABLE `user_module_access` DISABLE KEYS */;
/*!40000 ALTER TABLE `user_module_access` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `users`
--

DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `passwordHash` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `phone` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `roleId` int NOT NULL,
  `locationId` int DEFAULT NULL,
  `status` enum('ACTIVE','INACTIVE','SUSPENDED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `language` varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'en',
  `lastLoginAt` datetime(3) DEFAULT NULL,
  `passwordChangedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `failedLoginCount` int NOT NULL DEFAULT '0',
  `lockedUntil` datetime(3) DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  `createdById` int DEFAULT NULL,
  `employeeId` int DEFAULT NULL,
  `departmentId` int DEFAULT NULL,
  `reportingManagerId` int DEFAULT NULL,
  `teamId` int DEFAULT NULL,
  `dataScope` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ALL',
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_email_key` (`email`),
  UNIQUE KEY `users_employeeId_key` (`employeeId`),
  KEY `users_roleId_idx` (`roleId`),
  KEY `users_locationId_idx` (`locationId`),
  KEY `users_status_idx` (`status`),
  KEY `users_createdById_fkey` (`createdById`),
  KEY `users_teamId_idx` (`teamId`),
  KEY `users_departmentId_idx` (`departmentId`),
  KEY `users_reportingManagerId_idx` (`reportingManagerId`),
  CONSTRAINT `users_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `users_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `departments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `users_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `users_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `locations` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `users_reportingManagerId_fkey` FOREIGN KEY (`reportingManagerId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `users_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `roles` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `users_teamId_fkey` FOREIGN KEY (`teamId`) REFERENCES `teams` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `users`
--

LOCK TABLES `users` WRITE;
/*!40000 ALTER TABLE `users` DISABLE KEYS */;
INSERT INTO `users` VALUES (1,'System Administrator','admin@bsctextiles.com','$argon2id$v=19$m=19456,t=2,p=1$qS9BpBR/TrkSCx7Vze5b9g$AbCHotBLAn3PtIS1+Baa59QOw3EV0evvNG0A+QLX4Fc',NULL,1,4,'ACTIVE','kn','2026-12-01 13:40:19.668','2026-11-30 06:52:01.894',0,NULL,'2026-11-30 06:52:01.894','2026-12-01 13:40:30.376',NULL,NULL,NULL,NULL,NULL,'ALL'),(2,'HR Administrator','hr@bsctextiles.com','$argon2id$v=19$m=19456,t=2,p=1$OAts6lNRxg+6a/56y4Rfww$8hUNBEaXkGNoOWJz0BK62zW9S0awc5CFnYiX66DjPTA',NULL,2,4,'ACTIVE','en','2026-12-01 13:40:18.969','2026-11-30 06:52:01.931',0,NULL,'2026-11-30 06:52:01.931','2026-12-01 13:40:18.970',NULL,NULL,NULL,NULL,NULL,'ALL'),(7,'Test Executive','exec357034@bsctextiles.com','$argon2id$v=19$m=19456,t=2,p=1$toqCl3PcevIVdcRTlsSqmw$kN/TrMSB8oPu48NfpDeg3NjxBTf2C5BqfRF7TKvOzl0',NULL,3,1,'ACTIVE','en','2026-12-01 13:40:05.915','2026-12-01 19:10:05.671',0,NULL,'2026-12-01 19:10:05.671','2026-12-01 13:40:12.241',1,NULL,NULL,NULL,NULL,'ALL'),(8,'Test Manager','mgr357034@bsctextiles.com','$argon2id$v=19$m=19456,t=2,p=1$a/qjsh0e7sHOTpOd0uAwZg$tMl5tSbgiDu8sz2hAB7Sx47fOa390dHfvP08P+4z/B4',NULL,4,2,'ACTIVE','en','2026-12-01 13:40:06.030','2026-12-01 19:10:05.783',0,NULL,'2026-12-01 19:10:05.783','2026-12-01 13:40:12.287',1,NULL,NULL,NULL,NULL,'ALL');
/*!40000 ALTER TABLE `users` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Dumping routines for database 'bsc_hrms'
--
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-12-01 21:13:51
