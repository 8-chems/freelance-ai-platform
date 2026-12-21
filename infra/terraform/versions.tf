terraform {
  required_version = ">= 1.6.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # Recommended for team/production use: create an S3 bucket + DynamoDB lock table
  # and uncomment this block, then run `terraform init -migrate-state`.
  # backend "s3" {
  #   bucket         = "your-terraform-state-bucket"
  #   key            = "freelance-ai-platform/prod/terraform.tfstate"
  #   region         = "eu-north-1"
  #   dynamodb_table = "terraform-locks"
  #   encrypt        = true
  # }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = var.project_name
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}
