variable "project_name" {
  description = "Project prefix for AWS resource names"
  type        = string
  default     = "freelance-ai"
}

variable "environment" {
  description = "Deployment environment (dev, staging, prod)"
  type        = string
  default     = "prod"
}

variable "aws_region" {
  description = "AWS region to deploy into"
  type        = string
  default     = "eu-north-1"
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC"
  type        = string
  default     = "10.20.0.0/16"
}

variable "single_nat_gateway" {
  description = "Use a single NAT Gateway to reduce cost (set false for multi-AZ NAT HA in production)"
  type        = bool
  default     = true
}

variable "db_instance_class" {
  description = "RDS PostgreSQL instance class"
  type        = string
  default     = "db.t4g.micro"
}

variable "db_allocated_storage" {
  description = "Initial RDS storage in GB"
  type        = number
  default     = 20
}

variable "db_name" {
  description = "PostgreSQL database name"
  type        = string
  default     = "freelance"
}

variable "db_username" {
  description = "PostgreSQL master (owner) username"
  type        = string
  default     = "postgres"
}

variable "db_backup_retention_period" {
  description = "RDS automated backup retention in days (1 max on AWS Free Tier plan)"
  type        = number
  default     = 1
}

variable "web_cpu" {
  description = "Fargate CPU units for web service (1024 = 1 vCPU)"
  type        = number
  default     = 512
}

variable "web_memory" {
  description = "Fargate memory (MiB) for web service"
  type        = number
  default     = 1024
}

variable "web_desired_count" {
  description = "Number of running web tasks (set 0 to pause compute)"
  type        = number
  default     = 1
}

variable "worker_cpu" {
  description = "Fargate CPU units for worker service"
  type        = number
  default     = 256
}

variable "worker_memory" {
  description = "Fargate memory (MiB) for worker service"
  type        = number
  default     = 512
}

variable "worker_desired_count" {
  description = "Number of running worker tasks (set 0 to pause compute)"
  type        = number
  default     = 1
}

variable "image_tag" {
  description = "Docker image tag in ECR for web and worker"
  type        = string
  default     = "latest"
}

variable "acm_certificate_arn" {
  description = "Optional ACM certificate ARN for HTTPS on the ALB. Leave empty for HTTP-only."
  type        = string
  default     = ""
}
