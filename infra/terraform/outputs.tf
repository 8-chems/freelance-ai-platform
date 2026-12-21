output "alb_url" {
  description = "Public URL of the Application Load Balancer"
  value       = var.acm_certificate_arn != "" ? "https://${aws_lb.main.dns_name}" : "http://${aws_lb.main.dns_name}"
}

output "ecr_web_url" {
  description = "ECR repository URL for the web app"
  value       = aws_ecr_repository.web.repository_url
}

output "ecr_worker_url" {
  description = "ECR repository URL for the worker"
  value       = aws_ecr_repository.worker.repository_url
}

output "rds_endpoint" {
  description = "RDS PostgreSQL endpoint"
  value       = aws_db_instance.postgres.endpoint
}

output "s3_bucket_name" {
  description = "S3 bucket name for uploads"
  value       = aws_s3_bucket.uploads.bucket
}

output "secrets_arn" {
  description = "Secrets Manager ARN holding app environment variables"
  value       = aws_secretsmanager_secret.app.arn
}

output "ecs_cluster_name" {
  description = "ECS cluster name"
  value       = aws_ecs_cluster.main.name
}

output "ecs_web_service_name" {
  description = "ECS web service name"
  value       = aws_ecs_service.web.name
}

output "ecs_worker_service_name" {
  description = "ECS worker service name"
  value       = aws_ecs_service.worker.name
}

output "cloudwatch_web_log_group" {
  description = "CloudWatch Log Group for web"
  value       = aws_cloudwatch_log_group.web.name
}

output "cloudwatch_worker_log_group" {
  description = "CloudWatch Log Group for worker"
  value       = aws_cloudwatch_log_group.worker.name
}
